import type { QueryClient } from "@tanstack/svelte-query";
import { afterEach, describe, expect, it, vi } from "vitest";
import { unreadHolders, watchUnread } from "./live.svelte.ts";

// The unread count's focus and online listeners (task 41, C18): one set however many components
// hold them, gone with the last, and a burst of events read as one.

const fakeClient = () => {
  const invalidateQueries = vi.fn(() => Promise.resolve());
  return { client: { invalidateQueries } as unknown as QueryClient, invalidateQueries };
};

/** How often a listener spy saw the focus event, whatever the overloads say about its types. */
const focusCalls = (spy: { mock: { calls: unknown[][] } }) =>
  spy.mock.calls.filter(([type]) => type === "focus").length;

afterEach(() => {
  vi.restoreAllMocks();
  vi.useRealTimers();
});

describe("watchUnread", () => {
  it("adds one set of listeners for many holders and removes it with the last", () => {
    const add = vi.spyOn(window, "addEventListener");
    const remove = vi.spyOn(window, "removeEventListener");
    const { client } = fakeClient();
    const releases = [watchUnread(client), watchUnread(client), watchUnread(client)];
    expect(unreadHolders()).toBe(3);
    expect(focusCalls(add)).toBe(1);
    releases[0]!();
    releases[0]!();
    releases[1]!();
    expect(unreadHolders()).toBe(1);
    expect(focusCalls(remove)).toBe(0);
    releases[2]!();
    expect(unreadHolders()).toBe(0);
    expect(focusCalls(remove)).toBe(1);
  });

  it("reads once after a burst of focus and online events, and never after release", () => {
    vi.useFakeTimers();
    const { client, invalidateQueries } = fakeClient();
    const release = watchUnread(client);
    window.dispatchEvent(new Event("focus"));
    window.dispatchEvent(new Event("online"));
    window.dispatchEvent(new Event("focus"));
    vi.advanceTimersByTime(300);
    expect(invalidateQueries).toHaveBeenCalledOnce();
    window.dispatchEvent(new Event("focus"));
    release();
    vi.advanceTimersByTime(300);
    expect(invalidateQueries).toHaveBeenCalledOnce();
  });
});
