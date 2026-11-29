import { QueryClient, QueryObserver } from "@tanstack/svelte-query";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ACCOUNT, workspace, type WorkspaceEvent } from "#lib/api/index.ts";
import { scopedKey } from "#lib/features/query/keys.ts";
import { createInvalidator } from "#lib/features/realtime/invalidation.ts";
import { workspaceKeys } from "#lib/features/workspace/keys.ts";
import { connectionsKeys } from "./keys.ts";

// The overview's realtime path (task 29, D11, D17): a lifecycle or capabilities event refetches
// this connection's detail and the list, never another connection's page, and a burst inside the
// debounce window is one request.

const WS = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const HERE = "44444444-4444-4444-8444-444444444444";
const OTHER = "55555555-5555-4555-8555-555555555555";

const lifecycle = (connectionId: string): WorkspaceEvent =>
  ({
    event: "connection_lifecycle_changed",
    connection_id: connectionId,
    entity_id: connectionId,
    workspace_id: WS,
    emitted_at: "2026-11-24T12:00:00Z",
    lifecycle_state: "ready",
    status: "active",
  }) as WorkspaceEvent;

const capabilities = (connectionId: string): WorkspaceEvent =>
  ({
    event: "connection_capabilities_changed",
    connection_id: connectionId,
    entity_id: connectionId,
    workspace_id: WS,
    emitted_at: "2026-11-24T12:00:00Z",
    affected_objects: [],
  }) as unknown as WorkspaceEvent;

const access = (connectionId: string): WorkspaceEvent =>
  ({
    event: "connection_access_changed",
    connection_id: connectionId,
    entity_id: connectionId,
    workspace_id: WS,
    emitted_at: "2026-11-24T12:00:00Z",
  }) as unknown as WorkspaceEvent;

describe("connection events", () => {
  let client: QueryClient;
  let reads: Record<string, number>;

  let unsubscribe: (() => void)[] = [];

  /** Observe a key as a mounted page would, counting each fetch after the first. */
  async function observe(name: string, queryKey: readonly unknown[]) {
    reads[name] = -1;
    const observer = new QueryObserver(client, {
      queryKey,
      queryFn: async () => {
        reads[name] += 1;
        return name;
      },
      staleTime: Infinity,
    });
    unsubscribe.push(observer.subscribe(() => {}));
    await vi.waitFor(() => expect(reads[name]).toBe(0));
  }

  beforeEach(async () => {
    client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    reads = {};
    unsubscribe = [];
    await observe("here", connectionsKeys.detail(WS, HERE));
    await observe("other", connectionsKeys.detail(WS, OTHER));
    await observe("list", connectionsKeys.list(WS));
    await observe("board", workspaceKeys.board(WS, "summary"));
    await observe("migrations", scopedKey(workspace(WS), "migrations", "list"));
    await observe("notifications", scopedKey(ACCOUNT, "notifications", "unread"));
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
    for (const off of unsubscribe) off();
    client.clear();
  });

  it("refetches this connection, the list and the board on its lifecycle event", async () => {
    const invalidator = createInvalidator(client, WS);
    invalidator.event("connection_lifecycle_changed", lifecycle(HERE));
    await vi.advanceTimersByTimeAsync(300);
    expect(reads).toMatchObject({ here: 1, other: 0, list: 1, board: 1, migrations: 0 });
  });

  it("refetches this connection, the list, the board and governance on an access change", async () => {
    const invalidator = createInvalidator(client, WS);
    invalidator.event("connection_access_changed", access(HERE));
    await vi.advanceTimersByTimeAsync(300);
    expect(reads).toEqual({
      here: 1,
      other: 0,
      list: 1,
      board: 1,
      migrations: 1,
      notifications: 1,
    });
  });

  it("leaves this connection alone on another connection's access change", async () => {
    const invalidator = createInvalidator(client, WS);
    invalidator.event("connection_access_changed", access(OTHER));
    await vi.advanceTimersByTimeAsync(300);
    expect(reads).toMatchObject({ here: 0, other: 1 });
  });

  it("refetches nothing on this page for another connection's event", async () => {
    const invalidator = createInvalidator(client, WS);
    invalidator.event("connection_lifecycle_changed", lifecycle(OTHER));
    await vi.advanceTimersByTimeAsync(300);
    expect(reads.here).toBe(0);
    expect(reads.other).toBe(1);
  });

  it("refetches the privileges on a capabilities event", async () => {
    const invalidator = createInvalidator(client, WS);
    invalidator.event("connection_capabilities_changed", capabilities(HERE));
    await vi.advanceTimersByTimeAsync(300);
    expect(reads).toMatchObject({ here: 1, other: 0, list: 1, board: 0 });
  });

  it("collapses ten events inside the debounce window to one request", async () => {
    const invalidator = createInvalidator(client, WS);
    for (let i = 0; i < 10; i++) {
      invalidator.event("connection_lifecycle_changed", lifecycle(HERE));
      await vi.advanceTimersByTimeAsync(20);
    }
    await vi.advanceTimersByTimeAsync(300);
    expect(reads.here).toBe(1);
  });

  it("refreshes every connection when an event names none", async () => {
    const invalidator = createInvalidator(client, WS);
    invalidator.event("connection_lifecycle_changed");
    await vi.advanceTimersByTimeAsync(300);
    expect(reads).toMatchObject({ here: 1, other: 1, list: 1 });
  });
});
