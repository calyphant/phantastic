// Browser-only multi-tab SQL draft store persisted to sessionStorage keyed by
// `workspaceId:connectionId` (Phase 7 D16). Holds ONLY tab id, title, SQL text, and active tab id:
// never query results, confirm tokens, PIDs, or AI transcripts (C8, C9, F9).

import { SvelteMap } from "svelte/reactivity";

export interface QueryDraftTab {
  id: string;
  title: string;
  sql: string;
}

interface PersistedDrafts {
  tabs: QueryDraftTab[];
  activeTabId: string;
}

const STORAGE_PREFIX = "calyphant:query-drafts:";
const memoryFallback = new SvelteMap<string, PersistedDrafts>();

function storageKey(workspaceId: string, connectionId: string): string {
  return `${STORAGE_PREFIX}${workspaceId}:${connectionId}`;
}

function readStorage(key: string): PersistedDrafts | null {
  if (typeof window === "undefined") return null;
  try {
    if (window.sessionStorage) {
      const raw = window.sessionStorage.getItem(key);
      if (raw) {
        const parsed = JSON.parse(raw) as unknown;
        if (
          typeof parsed === "object" &&
          parsed !== null &&
          Array.isArray((parsed as PersistedDrafts).tabs) &&
          typeof (parsed as PersistedDrafts).activeTabId === "string"
        ) {
          const tabs = (parsed as PersistedDrafts).tabs
            .filter(
              (t): t is QueryDraftTab =>
                typeof t === "object" &&
                t !== null &&
                typeof t.id === "string" &&
                typeof t.title === "string" &&
                typeof t.sql === "string"
            )
            .map(({ id, title, sql }) => ({ id, title, sql }));
          if (tabs.length > 0) {
            return { tabs, activeTabId: (parsed as PersistedDrafts).activeTabId };
          }
        }
      }
    }
  } catch {
    // sessionStorage unavailable or corrupted; fall through to in-memory copy.
  }
  return memoryFallback.get(key) ?? null;
}

function writeStorage(key: string, value: PersistedDrafts): void {
  if (typeof window === "undefined") return;
  const clean: PersistedDrafts = {
    tabs: value.tabs.map(({ id, title, sql }) => ({ id, title, sql })),
    activeTabId: value.activeTabId,
  };
  memoryFallback.set(key, clean);
  try {
    if (window.sessionStorage) {
      window.sessionStorage.setItem(key, JSON.stringify(clean));
    }
  } catch {
    // Quota exceeded or storage blocked; memoryFallback keeps the session usable.
  }
}

function removeByPrefix(prefix: string): void {
  for (const k of [...memoryFallback.keys()]) {
    if (k.startsWith(prefix)) memoryFallback.delete(k);
  }
  try {
    if (typeof window === "undefined" || !window.sessionStorage) return;
    const toRemove: string[] = [];
    for (let i = 0; i < window.sessionStorage.length; i++) {
      const k = window.sessionStorage.key(i);
      if (k && k.startsWith(prefix)) toRemove.push(k);
    }
    for (const k of toRemove) window.sessionStorage.removeItem(k);
  } catch {
    // Ignore storage refusal during sign-out cleanup.
  }
}

/** Remove all persisted SQL drafts across every connection (called on logout/session end, D16). */
export function clearAllQueryDrafts(): void {
  removeByPrefix(STORAGE_PREFIX);
}

/** Remove all persisted SQL drafts for one workspace (called when access to it is revoked). */
export function clearWorkspaceQueryDrafts(workspaceId: string): void {
  removeByPrefix(`${STORAGE_PREFIX}${workspaceId}:`);
}

let nextSeq = 1;
const makeTabId = () =>
  typeof window === "undefined" ? "tab-1" : `tab-${Date.now()}-${nextSeq++}`;

export class QueryDraftStore {
  readonly key: string;
  tabs = $state<QueryDraftTab[]>([]);
  activeTabId = $state<string>("");
  #defaultTitle: (n: number) => string;

  constructor(
    workspaceId: string,
    connectionId: string,
    defaultTitle: (n: number) => string = (n) => `Query ${n}`
  ) {
    this.key = storageKey(workspaceId, connectionId);
    this.#defaultTitle = defaultTitle;
    const loaded = readStorage(this.key);
    if (loaded && loaded.tabs.length > 0) {
      this.tabs = loaded.tabs;
      this.activeTabId = loaded.tabs.some((t) => t.id === loaded.activeTabId)
        ? loaded.activeTabId
        : loaded.tabs[0].id;
    } else {
      const initial: QueryDraftTab = { id: makeTabId(), title: defaultTitle(1), sql: "" };
      this.tabs = [initial];
      this.activeTabId = initial.id;
    }
  }

  get activeTab(): QueryDraftTab {
    return this.tabs.find((t) => t.id === this.activeTabId) ?? this.tabs[0];
  }

  #persist(): void {
    writeStorage(this.key, { tabs: this.tabs, activeTabId: this.activeTabId });
  }

  selectTab(id: string): void {
    if (!this.tabs.some((t) => t.id === id)) return;
    this.activeTabId = id;
    this.#persist();
  }

  addTab(sql = "", title?: string): QueryDraftTab {
    const tab: QueryDraftTab = {
      id: makeTabId(),
      title: title?.trim() || this.#defaultTitle(this.tabs.length + 1),
      sql,
    };
    this.tabs = [...this.tabs, tab];
    this.activeTabId = tab.id;
    this.#persist();
    return tab;
  }

  closeTab(id: string): void {
    if (this.tabs.length <= 1) {
      this.tabs = [{ ...this.tabs[0], sql: "", title: this.#defaultTitle(1) }];
      this.activeTabId = this.tabs[0].id;
      this.#persist();
      return;
    }
    const idx = this.tabs.findIndex((t) => t.id === id);
    if (idx === -1) return;
    const next = this.tabs.filter((t) => t.id !== id);
    this.tabs = next;
    if (this.activeTabId === id) {
      this.activeTabId = next[Math.min(idx, next.length - 1)].id;
    }
    this.#persist();
  }

  renameTab(id: string, title: string): void {
    const trimmed = title.trim();
    if (!trimmed) return;
    this.tabs = this.tabs.map((t) => (t.id === id ? { ...t, title: trimmed } : t));
    this.#persist();
  }

  updateSql(sql: string, id = this.activeTabId): void {
    this.tabs = this.tabs.map((t) => (t.id === id ? { ...t, sql } : t));
    this.#persist();
  }

  /** Replace the active tab's SQL if empty or requested, otherwise open in a new tab. */
  replaceOrOpen(sql: string, options: { mode: "replace" | "new_tab"; title?: string }): void {
    if (options.mode === "new_tab") {
      this.addTab(sql, options.title);
      return;
    }
    this.updateSql(sql, this.activeTabId);
    if (options.title?.trim()) this.renameTab(this.activeTabId, options.title);
  }
}
