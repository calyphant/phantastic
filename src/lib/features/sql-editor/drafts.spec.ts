import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  clearAllQueryDrafts,
  clearWorkspaceQueryDrafts,
  QueryDraftStore,
} from "./drafts.svelte.ts";

function installMemorySessionStorage() {
  const data = new Map<string, string>();
  const orig = globalThis.window;
  Object.defineProperty(globalThis, "window", {
    configurable: true,
    value: {
      sessionStorage: {
        getItem: (k: string) => data.get(k) ?? null,
        setItem: (k: string, v: string) => {
          data.set(k, v);
        },
        removeItem: (k: string) => {
          data.delete(k);
        },
        key: (i: number) => [...data.keys()][i] ?? null,
        get length() {
          return data.size;
        },
      },
    },
  });
  return () => {
    Object.defineProperty(globalThis, "window", { configurable: true, value: orig });
  };
}

describe("QueryDraftStore", () => {
  let restoreWindow: () => void;

  beforeEach(() => {
    restoreWindow = installMemorySessionStorage();
  });

  afterEach(() => {
    clearAllQueryDrafts();
    restoreWindow();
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
    const mem = new QueryDraftStore("ws-2", "conn-z");
    mem.updateSql("SELECT 99;");
    expect(new QueryDraftStore("ws-2", "conn-z").activeTab.sql).toBe("SELECT 99;");
  });

  it("does not leak drafts across instances when window is undefined (SSR)", () => {
    restoreWindow();
    const ssrA = new QueryDraftStore("ws-ssr", "conn-1");
    ssrA.updateSql("SELECT secret;");
    const ssrB = new QueryDraftStore("ws-ssr", "conn-1");
    expect(ssrB.activeTab.sql).toBe("");
    restoreWindow = installMemorySessionStorage();
  });

  it("closes tabs safely and always keeps at least one tab", () => {
    const store = new QueryDraftStore("ws-1", "conn-a");
    store.updateSql("SELECT 1;");
    store.closeTab(store.activeTabId);
    expect(store.tabs).toHaveLength(1);
    expect(store.activeTab.sql).toBe("");
  });

  it("clears only one workspace's drafts via clearWorkspaceQueryDrafts", () => {
    const a = new QueryDraftStore("ws-a", "conn-1");
    a.updateSql("SELECT 'a';");
    const b = new QueryDraftStore("ws-b", "conn-1");
    b.updateSql("SELECT 'b';");

    clearWorkspaceQueryDrafts("ws-a");
    expect(new QueryDraftStore("ws-a", "conn-1").activeTab.sql).toBe("");
    expect(new QueryDraftStore("ws-b", "conn-1").activeTab.sql).toBe("SELECT 'b';");
  });
});
