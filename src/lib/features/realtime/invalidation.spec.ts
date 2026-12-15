import { QueryClient, QueryObserver } from "@tanstack/svelte-query";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ACCOUNT, workspace, type WorkspaceEvent } from "#lib/api/index.ts";
import { migrationsKeys } from "#lib/features/migrations/keys.ts";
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
    // The drift block lives in the policy read (Phase 6 D22).
    await observe("migrations", migrationsKeys.policy(ws, CONN));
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

// Phase 6 task 10 (D7, D9): migrations frames narrow to the connection, and to the migration where
// the resource is per migration. The timeline list is never refetched by a lifecycle frame: its
// one row is patched by the timeline itself.
describe("invalidation map, migrations", () => {
  const MIG = "a0000000-0000-4000-8000-000000000001";
  const OTHER_MIG = "a0000000-0000-4000-8000-000000000002";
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
    await observe("list", migrationsKeys.list(ws, CONN));
    await observe("row", migrationsKeys.row(ws, CONN, MIG));
    await observe("otherRow", migrationsKeys.row(ws, CONN, OTHER_MIG));
    await observe("applyStatus", migrationsKeys.applyStatus(ws, CONN));
    await observe("approval", migrationsKeys.approval(ws, CONN, MIG));
    await observe("otherApproval", migrationsKeys.approval(ws, CONN, OTHER_MIG));
    await observe("approvals", migrationsKeys.approvals(ws, CONN, { status: "pending" }));
    await observe("otherList", migrationsKeys.list(ws, OTHER_CONN));
    await observe("otherRowB", migrationsKeys.row(ws, OTHER_CONN, MIG));
    await observe("otherStatus", migrationsKeys.applyStatus(ws, OTHER_CONN));
    await observe("runs", migrationsKeys.run(ws, "r0000000-0000-4000-8000-000000000001"));
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
    for (const off of unsubscribe) off();
    client.clear();
  });

  it("refetches one row of A and nothing of B on migration_applied for A", async () => {
    const invalidator = createInvalidator(client, WS);
    invalidator.event("migration_applied", frame("migration_applied", { migration_id: MIG }));
    await vi.advanceTimersByTimeAsync(300);
    expect(reads).toMatchObject({
      list: 0,
      row: 1,
      otherRow: 0,
      applyStatus: 1,
      otherList: 0,
      otherRowB: 0,
      otherStatus: 0,
    });
  });

  it("refetches that migration's approval status on migration_approval_approved", async () => {
    const invalidator = createInvalidator(client, WS);
    invalidator.event(
      "migration_approval_approved",
      frame("migration_approval_approved", { migration_id: MIG, type: "governance_event" })
    );
    await vi.advanceTimersByTimeAsync(300);
    expect(reads).toMatchObject({
      approval: 1,
      otherApproval: 0,
      approvals: 1,
      row: 1,
      otherRow: 0,
      list: 0,
      otherList: 0,
    });
  });

  it("refetches every open run on a promotion frame, whichever connection it names", async () => {
    const invalidator = createInvalidator(client, WS);
    invalidator.event(
      "migration_promotion_item_applied",
      frame("migration_promotion_item_applied", { connection_id: OTHER_CONN })
    );
    await vi.advanceTimersByTimeAsync(300);
    expect(reads.runs).toBe(1);
    expect(reads.list).toBe(0);
  });

  it("refetches the open run on every promotion frame (task 70, D9)", async () => {
    const invalidator = createInvalidator(client, WS);
    const events = [
      "migration_promotion_status_changed",
      "migration_promotion_imported",
      "migration_promotion_apply_started",
      "migration_promotion_applied",
      "migration_promotion_cancel_requested",
      "migration_promotion_cancelled",
      "migration_promotion_drift_checked",
      "migration_promotion_item_applying",
      "migration_promotion_item_applied",
      "migration_promotion_item_already_applied",
      "migration_promotion_item_failed",
    ] as const;
    for (const event of events) {
      invalidator.event(event, frame(event));
      // Past the debounce window, so each frame refetches once instead of collapsing.
      await vi.advanceTimersByTimeAsync(300);
    }
    expect(reads.runs).toBe(events.length);
    // The environment frames govern the environments list, not the open run.
    for (const event of [
      "migration_promotion_environment_created",
      "migration_promotion_environment_updated",
      "migration_promotion_environment_deleted",
    ] as const) {
      invalidator.event(event, frame(event));
      await vi.advanceTimersByTimeAsync(300);
    }
    expect(reads.runs).toBe(events.length);
  });

  it("refreshes the whole area once when a frame names no connection", async () => {
    const invalidator = createInvalidator(client, WS);
    invalidator.event(
      "migration_applied",
      frame("migration_applied", { connection_id: undefined })
    );
    await vi.advanceTimersByTimeAsync(300);
    expect([reads.list, reads.otherList, reads.row, reads.otherStatus]).toEqual([1, 1, 1, 1]);
  });

  it("refetches everything on an unknown event", async () => {
    const invalidator = createInvalidator(client, WS);
    invalidator.everything();
    await vi.advanceTimersByTimeAsync(300);
    expect(Object.values(reads).every((n) => n === 1)).toBe(true);
  });
});
