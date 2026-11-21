import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { render } from "vitest-browser-svelte";
import { expectNoAxeViolations } from "#lib/testing/axe.ts";
import Countdown from "./Countdown.svelte";

describe("Countdown", () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["setInterval", "clearInterval", "Date"] });
    vi.setSystemTime(Date.parse("2026-11-21T12:00:00Z"));
  });
  afterEach(() => vi.useRealTimers());

  const live = (container: Element) => container.querySelector("[aria-live]")!;

  it("ticks every second and announces only once a minute", async () => {
    const screen = await render(Countdown, { source: { expiresInSeconds: 125 } });
    const region = live(screen.container);
    expect(screen.container.textContent).toContain("2:05");
    expect(region.textContent).toBe("3 min left");

    await vi.advanceTimersByTimeAsync(4_000);
    expect(screen.container.textContent).toContain("2:01");
    expect(region.textContent).toBe("3 min left");

    await vi.advanceTimersByTimeAsync(1_000);
    expect(region.textContent).toBe("2 min left");

    await vi.advanceTimersByTimeAsync(66_000);
    expect(region.textContent).toBe("Less than a minute left");
    await expectNoAxeViolations(screen.container);
  });

  it("calls onExpire exactly once and then stops", async () => {
    const onExpire = vi.fn();
    const screen = await render(Countdown, { source: { expiresInSeconds: 2 }, onExpire });
    await vi.advanceTimersByTimeAsync(10_000);
    expect(onExpire).toHaveBeenCalledOnce();
    expect(live(screen.container).textContent).toBe("Expired");
  });

  it("expires at once for a deadline already past", async () => {
    const onExpire = vi.fn();
    await render(Countdown, {
      source: { expiresAt: "2026-11-21T11:00:00Z", serverNow: "2026-11-21T12:00:00Z" },
      onExpire,
    });
    expect(onExpire).toHaveBeenCalledOnce();
  });

  it("starts a new count, with a new expiry call, for a new deadline", async () => {
    const onExpire = vi.fn();
    const screen = await render(Countdown, { source: { expiresInSeconds: 1 }, onExpire });
    await vi.advanceTimersByTimeAsync(2_000);
    expect(onExpire).toHaveBeenCalledOnce();
    await screen.rerender({ source: { expiresInSeconds: 30 }, receivedAt: Date.now(), onExpire });
    expect(live(screen.container).textContent).toBe("Less than a minute left");
    await vi.advanceTimersByTimeAsync(31_000);
    expect(onExpire).toHaveBeenCalledTimes(2);
  });

  it("stops its timer on destroy", async () => {
    const onExpire = vi.fn();
    const screen = await render(Countdown, { source: { expiresInSeconds: 5 }, onExpire });
    screen.unmount();
    await vi.advanceTimersByTimeAsync(10_000);
    expect(onExpire).not.toHaveBeenCalled();
  });
});
