import { flushSync } from "svelte";
import { describe, expect, it, vi } from "vitest";
import { page } from "vitest/browser";
import { render } from "vitest-browser-svelte";
import Fixture from "./intent-mutation.fixture.svelte";
import type { Intent, IntentMutation } from "./intent-mutation.svelte.ts";

/** A request the spec settles by hand. */
function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (error: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

function setup(idempotent: boolean) {
  const calls: { vars: string; intent: Intent; reply: ReturnType<typeof deferred<string>> }[] = [];
  const fn = vi.fn((vars: string, intent: Intent) => {
    const reply = deferred<string>();
    calls.push({ vars, intent, reply });
    return reply.promise;
  });
  let mutation!: IntentMutation<string, string>;
  render(Fixture, { fn, idempotent, expose: (exposed) => (mutation = exposed) });
  return { calls, fn, mutation };
}

describe("createIntentMutation", () => {
  it("sends a double click once and is pending in the same tick", async () => {
    const { calls, mutation } = setup(true);
    const first = mutation.submit("a");
    const second = mutation.submit("a");
    expect(mutation.pending).toBe(true);
    expect(second).toBe(first);
    await vi.waitFor(() => expect(calls).toHaveLength(1));
    calls[0].reply.resolve("done");
    await expect(first).resolves.toBe("done");
    flushSync();
    expect(mutation.pending).toBe(false);
    expect(mutation.data).toBe("done");
  });

  it("makes one key per intent and keeps it for the retry, once", async () => {
    const { calls, mutation } = setup(true);
    const failed = mutation.submit("a");
    await vi.waitFor(() => expect(calls).toHaveLength(1));
    calls[0].reply.reject(new Error("lost"));
    await expect(failed).rejects.toThrow("lost");
    expect(mutation.canRetry).toBe(true);

    const retried = mutation.retry();
    await vi.waitFor(() => expect(calls).toHaveLength(2));
    expect(calls[1].intent.idempotencyKey).toBe(calls[0].intent.idempotencyKey);
    expect(calls[1].vars).toBe("a");
    calls[1].reply.reject(new Error("lost again"));
    await expect(retried).rejects.toThrow("lost again");

    // C14: an idempotent request is retried once, not twice.
    expect(mutation.canRetry).toBe(false);
    await expect(mutation.retry()).rejects.toThrow();
    expect(calls).toHaveLength(2);

    const next = mutation.submit("b");
    await vi.waitFor(() => expect(calls).toHaveLength(3));
    expect(calls[2].intent.idempotencyKey).toMatch(/^[0-9a-f-]{36}$/);
    expect(calls[2].intent.idempotencyKey).not.toBe(calls[0].intent.idempotencyKey);
    calls[2].reply.resolve("ok");
    await next;
  });

  it("never retries by itself and offers no retry for a route that is not idempotent", async () => {
    const { calls, mutation } = setup(false);
    const failed = mutation.submit("a");
    await vi.waitFor(() => expect(calls).toHaveLength(1));
    expect(calls[0].intent.idempotencyKey).toBeUndefined();
    calls[0].reply.reject(new Error("500"));
    await expect(failed).rejects.toThrow();
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(calls).toHaveLength(1);
    expect(mutation.canRetry).toBe(false);
    await expect(mutation.retry()).rejects.toThrow();
  });

  it("ignores reset while a submission is in flight", async () => {
    const { calls, mutation } = setup(true);
    const sent = mutation.submit("a");
    mutation.reset();
    expect(mutation.pending).toBe(true);
    await vi.waitFor(() => expect(calls).toHaveLength(1));
    calls[0].reply.resolve("ok");
    await sent;
  });

  it("disables the submit button while the submission is in flight", async () => {
    const { calls } = setup(true);
    const button = page.getByRole("button", { name: "Save" });
    await button.click();
    await expect.element(button).toBeDisabled();
    await vi.waitFor(() => expect(calls).toHaveLength(1));
    calls[0].reply.resolve("ok");
    await expect.element(button).toBeEnabled();
  });
});
