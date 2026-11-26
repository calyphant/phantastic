import { QueryClient, QueryObserver } from "@tanstack/svelte-query";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ACCOUNT, workspace, type WorkspaceEvent } from "#lib/api/index.ts";
import { scopedKey } from "#lib/features/query/keys.ts";
import { createInvalidator } from "./invalidation.ts";

// The map entries the Phase 4 contract sync added (e998039): table writes refresh row reads and
// nothing else, and a failing drift scan refreshes governance and the inbox. Each case observes
// keys as a mounted page would and counts the refetches the event causes.

const WS = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const CONN = "44444444-4444-4444-8444-444444444444";
const ws = workspace(WS);

const frame = (event: string): WorkspaceEvent =>
  ({
    event,
    connection_id: CONN,
    workspace_id: WS,
    emitted_at: "2026-11-26T12:00:00Z",
  }) as unknown as WorkspaceEvent;

describe("invalidation map", () => {
  let client: QueryClient;
  let reads: Record<string, number>;
  let unsubscribe: (() => void)[] = [];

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
    await observe("rows", scopedKey(ws, "tables", "rows", CONN, "public.users"));
    await observe("locks", scopedKey(ws, "tables", "locks", CONN));
    await observe("tableList", scopedKey(ws, "tables", "list", CONN));
    await observe("schema", scopedKey(ws, "schema", "tables", CONN));
    await observe("migrations", scopedKey(ws, "migrations", "list"));
    await observe("notifications", scopedKey(ACCOUNT, "notifications", "unread"));
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
    for (const off of unsubscribe) off();
    client.clear();
  });

  it("refetches only row reads on table_rows_changed", async () => {
    const invalidator = createInvalidator(client, WS);
    invalidator.event("table_rows_changed", frame("table_rows_changed"));
    await vi.advanceTimersByTimeAsync(300);
    expect(reads).toEqual({
      rows: 1,
      locks: 0,
      tableList: 0,
      schema: 0,
      migrations: 0,
      notifications: 0,
    });
  });

  it("refetches governance and the inbox on drift_scan_failing", async () => {
    const invalidator = createInvalidator(client, WS);
    invalidator.event("drift_scan_failing", frame("drift_scan_failing"));
    await vi.advanceTimersByTimeAsync(300);
    expect(reads).toEqual({
      rows: 0,
      locks: 0,
      tableList: 0,
      schema: 0,
      migrations: 1,
      notifications: 1,
    });
  });

  it("collapses two row frames inside the debounce window to one refetch", async () => {
    const invalidator = createInvalidator(client, WS);
    invalidator.event("table_rows_changed", frame("table_rows_changed"));
    await vi.advanceTimersByTimeAsync(100);
    invalidator.event("table_rows_changed", frame("table_rows_changed"));
    await vi.advanceTimersByTimeAsync(300);
    expect(reads.rows).toBe(1);
  });

  it("refetches nothing once disposed", async () => {
    const invalidator = createInvalidator(client, WS);
    invalidator.event("table_rows_changed", frame("table_rows_changed"));
    invalidator.dispose();
    await vi.advanceTimersByTimeAsync(300);
    expect(reads.rows).toBe(0);
  });
});
