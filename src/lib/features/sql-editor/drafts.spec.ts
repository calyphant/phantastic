import { afterEach, describe, expect, it, vi } from "vitest";
import { clearAllQueryDrafts, QueryDraftStore } from "./drafts.svelte.ts";

describe("QueryDraftStore", () => {
  afterEach(() => {
    clearAllQueryDrafts();
    vi.restoreAllMocks();
  });

  it("persists tabs, activeTabId, and SQL separately per workspace:connection", () => {
    const a = new QueryDraftStore("ws-1", "conn-a");
    a.updateSql("SELECT 1;");
    const t2 = a.addTab("SELECT 2;", "Second");
    a.selectTab(t2.id);

    const b = new QueryDraftStore("ws-1", "conn-b");
    expect(b.activeTab.sql).toBe("");

    const reloaded = new QueryDraftStore("ws-1", "conn-a");
    expect(reloaded.tabs).toHaveLength(2);
    expect(reloaded.activeTab.title).toBe("Second");
    expect(reloaded.activeTab.sql).toBe("SELECT 2;");
  });

  it("clears all drafts on logout and falls back to memory when storage throws", () => {
    const store = new QueryDraftStore("ws-1", "conn-a");
    store.updateSql("SELECT 42;");
    clearAllQueryDrafts();
    expect(new QueryDraftStore("ws-1", "conn-a").activeTab.sql).toBe("");

    const orig = globalThis.window;
    Object.defineProperty(globalThis, "window", {
      configurable: true,
      value: {
        sessionStorage: {
          getItem: () => {
            throw new Error("denied");
          },
          setItem: () => {
            throw new Error("denied");
          },
          removeItem: () => {
            throw new Error("denied");
          },
          key: () => null,
          length: 0,
        },
      },
    });
    try {
      const mem = new QueryDraftStore("ws-2", "conn-z");
      mem.updateSql("SELECT 99;");
      expect(new QueryDraftStore("ws-2", "conn-z").activeTab.sql).toBe("SELECT 99;");
    } finally {
      Object.defineProperty(globalThis, "window", { configurable: true, value: orig });
    }
  });

  it("closes tabs safely and always keeps at least one tab", () => {
    const store = new QueryDraftStore("ws-1", "conn-a");
    store.updateSql("SELECT 1;");
    store.closeTab(store.activeTabId);
    expect(store.tabs).toHaveLength(1);
    expect(store.activeTab.sql).toBe("");
  });
});
