import { QueryClient, QueryObserver } from "@tanstack/svelte-query";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ACCOUNT, workspace, type WorkspaceEvent } from "#lib/api/index.ts";
import { scopedKey } from "#lib/features/query/keys.ts";
import { tablesKeys } from "#lib/features/tables/keys.ts";
import { createInvalidator } from "./invalidation.ts";

// The map entries the Phase 4 contract sync added (e998039): table writes refresh the rows of the
// one table they name and nothing else (Phase 4 task 9), and a failing drift scan refreshes
// governance and the inbox. Each case observes keys as a mounted page would and counts the
// refetches the event causes.

const WS = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const CONN = "44444444-4444-4444-8444-444444444444";
const OTHER_CONN = "55555555-5555-4555-8555-555555555555";
const ws = workspace(WS);

const frame = (event: string, fields: Record<string, unknown> = {}): WorkspaceEvent =>
  ({
    event,
    connection_id: CONN,
    schema_name: "public",
    table_name: "users",
    workspace_id: WS,
    emitted_at: "2026-11-26T12:00:00Z",
    ...fields,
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
    await observe("rows", tablesKeys.rows(ws, CONN, "public", "users", {}, 0));
    await observe("otherTable", tablesKeys.rows(ws, CONN, "public", "big", {}, 0));
    await observe("otherSchema", tablesKeys.rows(ws, CONN, "sales", "users", {}, 0));
    await observe("otherConnection", tablesKeys.rows(ws, OTHER_CONN, "public", "users", {}, 0));
    await observe("locks", tablesKeys.locks(ws, CONN, "public", "users"));
    await observe("total", tablesKeys.total(ws, CONN, "public", "users"));
    await observe("otherTotal", tablesKeys.total(ws, CONN, "public", "big"));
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

  it("refetches only this table's rows and row count on table_rows_changed", async () => {
    const invalidator = createInvalidator(client, WS);
    invalidator.event("table_rows_changed", frame("table_rows_changed"));
    await vi.advanceTimersByTimeAsync(300);
    expect(reads).toEqual({
      rows: 1,
      otherTable: 0,
      otherSchema: 0,
      otherConnection: 0,
      locks: 0,
      // The export menu's count: a stale one would name a capped file as the whole table.
      total: 1,
      otherTotal: 0,
      tableList: 0,
      schema: 0,
      migrations: 0,
      notifications: 0,
    });
  });

  it("reads the structure again on external_drift_detected, which now covers triggers", async () => {
    const invalidator = createInvalidator(client, WS);
    invalidator.event("external_drift_detected", frame("external_drift_detected"));
    await vi.advanceTimersByTimeAsync(300);
    expect(reads).toMatchObject({ schema: 1, tableList: 1, migrations: 1 });
  });

  it("refetches governance and the inbox on drift_scan_failing", async () => {
    const invalidator = createInvalidator(client, WS);
    invalidator.event("drift_scan_failing", frame("drift_scan_failing"));
    await vi.advanceTimersByTimeAsync(300);
    expect(reads).toEqual({
      rows: 0,
      otherTable: 0,
      otherSchema: 0,
      otherConnection: 0,
      locks: 0,
      total: 0,
      otherTotal: 0,
      tableList: 0,
      schema: 0,
      migrations: 1,
      notifications: 1,
    });
  });

  it("leaves this table alone on another table's or another connection's write", async () => {
    const invalidator = createInvalidator(client, WS);
    invalidator.event("table_rows_changed", frame("table_rows_changed", { table_name: "big" }));
    invalidator.event(
      "table_rows_changed",
      frame("table_rows_changed", { connection_id: OTHER_CONN })
    );
    await vi.advanceTimersByTimeAsync(300);
    expect(reads.rows).toBe(0);
    expect(reads.otherTable).toBe(1);
    expect(reads.otherConnection).toBe(1);
    expect(reads.otherSchema).toBe(0);
  });

  it("refreshes every table's rows once when the frame does not name its table", async () => {
    const invalidator = createInvalidator(client, WS);
    invalidator.event("table_rows_changed", frame("table_rows_changed", { table_name: undefined }));
    await vi.advanceTimersByTimeAsync(300);
    expect([reads.rows, reads.otherTable, reads.otherSchema, reads.otherConnection]).toEqual([
      1, 1, 1, 1,
    ]);
  });

  it("refreshes presence only, for this table only, on a lock frame", async () => {
    const invalidator = createInvalidator(client, WS);
    invalidator.event("row_lock_released", frame("row_lock_released", { pk_value: "1" }));
    invalidator.event("row_lock_claimed", frame("row_lock_claimed", { table_name: "big" }));
    await vi.advanceTimersByTimeAsync(300);
    expect(reads.locks).toBe(1);
    expect(reads.rows).toBe(0);
    expect(reads.otherTable).toBe(0);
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
