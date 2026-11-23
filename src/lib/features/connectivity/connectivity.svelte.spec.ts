import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Connectivity, MAX_CHECKS } from "./connectivity.svelte.ts";
import { guardReload, isReloadShortcut } from "./hold.ts";

// The monitor behind the offline cover (D4, C16, C18): the browser's `offline` is believed, its
// `online` and a lost call are probed, the automatic checks end, and held calls go out on return.

beforeEach(() => vi.useFakeTimers());
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

function setup(reachable: () => boolean = () => true, navigatorOnline = true) {
  const probe = vi.fn(async () => reachable());
  const monitor = new Connectivity({ probe, navigatorOnline: () => navigatorOnline });
  const changes: boolean[] = [];
  monitor.subscribe((online) => changes.push(online));
  const release = monitor.start();
  return { monitor, probe, changes, release };
}

const goOffline = () => window.dispatchEvent(new Event("offline"));
const goOnline = () => window.dispatchEvent(new Event("online"));

describe("Connectivity", () => {
  it("believes the browser's offline at once and probes its online before believing it", async () => {
    let up = false;
    const { monitor, changes, release } = setup(() => up);
    goOffline();
    expect(monitor.online).toBe(false);
    expect(monitor.offlineSince).not.toBeNull();
    goOnline();
    await vi.advanceTimersByTimeAsync(0);
    expect(monitor.online).toBe(false);
    up = true;
    goOnline();
    await vi.advanceTimersByTimeAsync(0);
    expect(monitor.online).toBe(true);
    expect(monitor.offlineSince).toBeNull();
    expect(changes).toEqual([false, true]);
    release();
  });

  it("starts offline when the browser already is", () => {
    const { monitor, release } = setup(() => false, false);
    expect(monitor.online).toBe(false);
    release();
  });

  it("checks a lost call with a probe: offline only when the site does not answer", async () => {
    let up = true;
    const { monitor, probe, changes, release } = setup(() => up);
    monitor.reportFailure();
    await vi.advanceTimersByTimeAsync(0);
    expect(monitor.online).toBe(true);
    expect(changes).toEqual([]);
    up = false;
    monitor.reportFailure();
    await vi.advanceTimersByTimeAsync(0);
    expect(monitor.online).toBe(false);
    const probes = probe.mock.calls.length;
    monitor.reportFailure();
    await vi.advanceTimersByTimeAsync(0);
    expect(probe.mock.calls.length).toBe(probes);
    release();
  });

  it("comes back by itself on the automatic checks", async () => {
    let up = false;
    const { monitor, release } = setup(() => up);
    goOffline();
    await vi.advanceTimersByTimeAsync(2_000);
    expect(monitor.online).toBe(false);
    up = true;
    await vi.advanceTimersByTimeAsync(4_000);
    expect(monitor.online).toBe(true);
    release();
  });

  it("stops checking after MAX_CHECKS and says so; Try now still works (C16)", async () => {
    let up = false;
    const { monitor, probe, release } = setup(() => up);
    goOffline();
    await vi.advanceTimersByTimeAsync(60 * 60_000);
    expect(probe).toHaveBeenCalledTimes(MAX_CHECKS);
    expect(monitor.gaveUp).toBe(true);
    await vi.advanceTimersByTimeAsync(60 * 60_000);
    expect(probe).toHaveBeenCalledTimes(MAX_CHECKS);
    up = true;
    await monitor.check();
    expect(monitor.online).toBe(true);
    expect(monitor.gaveUp).toBe(false);
    release();
  });

  it("holds calls while offline and lets them all go on return", async () => {
    let up = false;
    const { monitor, release } = setup(() => up);
    await expect(monitor.whenOnline()).resolves.toBeUndefined();
    goOffline();
    const sent: number[] = [];
    void monitor.whenOnline().then(() => sent.push(1));
    void monitor.whenOnline().then(() => sent.push(2));
    await vi.advanceTimersByTimeAsync(0);
    expect(sent).toEqual([]);
    up = true;
    await monitor.check();
    await vi.advanceTimersByTimeAsync(0);
    expect(sent).toEqual([1, 2]);
    release();
  });

  it("drops a held call whose signal aborts", async () => {
    const { monitor, release } = setup(() => false);
    goOffline();
    const controller = new AbortController();
    const held = monitor.whenOnline(controller.signal);
    controller.abort(new DOMException("Aborted", "AbortError"));
    await expect(held).rejects.toThrow("Aborted");
    release();
  });

  it("adds one set of listeners for many holders and removes it with the last (C18)", () => {
    const add = vi.spyOn(window, "addEventListener");
    const remove = vi.spyOn(window, "removeEventListener");
    const count = (spy: { mock: { calls: unknown[][] } }) =>
      spy.mock.calls.filter(([type]) => type === "offline").length;
    const monitor = new Connectivity({ probe: async () => true, navigatorOnline: () => true });
    const first = monitor.start();
    const second = monitor.start();
    expect(count(add)).toBe(1);
    first();
    first();
    expect(count(remove)).toBe(0);
    second();
    expect(count(remove)).toBe(1);
  });
});

describe("guardReload", () => {
  const press = (init: KeyboardEventInit) => {
    const event = new KeyboardEvent("keydown", { cancelable: true, bubbles: true, ...init });
    window.dispatchEvent(event);
    return event.defaultPrevented;
  };
  const unload = () => {
    const event = new Event("beforeunload", { cancelable: true });
    window.dispatchEvent(event);
    return event.defaultPrevented;
  };

  it.each([
    [{ key: "F5" }, true],
    [{ key: "r", ctrlKey: true }, true],
    [{ key: "R", ctrlKey: true, shiftKey: true }, true],
    [{ key: "r", metaKey: true }, true],
    [{ key: "r" }, false],
    [{ key: "r", ctrlKey: true, altKey: true }, false],
    [{ key: "s", ctrlKey: true }, false],
  ])("%j is a reload shortcut: %s", (init, expected) => {
    expect(isReloadShortcut(new KeyboardEvent("keydown", init))).toBe(expected);
  });

  it("swallows the reload shortcuts and asks before unload only while offline", () => {
    const state = { online: true };
    const stop = guardReload(state);
    expect(press({ key: "r", ctrlKey: true })).toBe(false);
    expect(unload()).toBe(false);
    state.online = false;
    expect(press({ key: "r", ctrlKey: true })).toBe(true);
    expect(press({ key: "F5" })).toBe(true);
    expect(press({ key: "a" })).toBe(false);
    expect(unload()).toBe(true);
    stop();
    expect(press({ key: "F5" })).toBe(false);
    expect(unload()).toBe(false);
  });
});
