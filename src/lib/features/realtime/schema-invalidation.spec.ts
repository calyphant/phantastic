import { QueryClient, QueryObserver } from "@tanstack/svelte-query";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { workspace, type WorkspaceEvent } from "#lib/api/index.ts";
import { schemaKeys } from "#lib/features/schema/keys.ts";
import { tablesKeys } from "#lib/features/tables/keys.ts";
import { createInvalidator } from "./invalidation.ts";

// Phase 5 task 10 (D31): a schema frame refreshes the schema it names, a table frame the table
// detail it names, and a frame for another connection nothing of this one.

const WS = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const CONN = "44444444-4444-4444-8444-444444444444";
const OTHER = "55555555-5555-4555-8555-555555555555";
const ws = workspace(WS);

const frame = (event: string, fields: Record<string, unknown>): WorkspaceEvent =>
  ({
    event,
    connection_id: CONN,
    workspace_id: WS,
    emitted_at: "2026-12-01T12:00:00Z",
    ...fields,
  }) as unknown as WorkspaceEvent;

const epochOf = (schema: string, table: string) => ({
  object_type: "table",
  schema_name: schema,
  table_name: table,
  object_name: table,
  epoch: 8,
  connection_schema_epoch: 8,
});

describe("schema invalidation", () => {
  let client: QueryClient;
  let reads: Record<string, number>;
  let off: (() => void)[] = [];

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
    off.push(observer.subscribe(() => {}));
    await vi.waitFor(() => expect(reads[name]).toBe(0));
  }

  beforeEach(async () => {
    client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    reads = {};
    off = [];
    await observe("publicList", schemaKeys.tables(ws, CONN, "public"));
    await observe("salesList", schemaKeys.tables(ws, CONN, "sales"));
    await observe("otherConnList", schemaKeys.tables(ws, OTHER, "public"));
    await observe("usersDetail", tablesKeys.detail(ws, CONN, "public", "users"));
    await observe("ordersDetail", tablesKeys.detail(ws, CONN, "public", "orders"));
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
    for (const stop of off) stop();
    client.clear();
  });

  it("refreshes only the schema an editor frame names", async () => {
    const invalidator = createInvalidator(client, WS);
    invalidator.event(
      "schema_changed",
      frame("schema_changed", { schema_name: "sales", table_name: null, origin: "schema_editor" })
    );
    await vi.advanceTimersByTimeAsync(300);
    expect(reads.salesList).toBe(1);
    expect(reads.publicList).toBe(0);
    expect(reads.otherConnList).toBe(0);
  });

  it("refreshes every schema once on a migration frame", async () => {
    const invalidator = createInvalidator(client, WS);
    invalidator.event(
      "schema_changed",
      frame("schema_changed", { schema_name: null, origin: "migration" })
    );
    await vi.advanceTimersByTimeAsync(300);
    expect(reads.publicList).toBe(1);
    expect(reads.salesList).toBe(1);
  });

  it("refetches the named table's detail on a trigger change", async () => {
    const invalidator = createInvalidator(client, WS);
    invalidator.event(
      "table_schema_epoch_changed",
      frame("table_schema_epoch_changed", { object_schema_epochs: [epochOf("public", "users")] })
    );
    await vi.advanceTimersByTimeAsync(300);
    expect(reads.usersDetail).toBe(1);
    expect(reads.ordersDetail).toBe(0);
    expect(reads.publicList).toBe(0);
  });

  it("refetches nothing of this connection on another connection's frame", async () => {
    const invalidator = createInvalidator(client, WS);
    invalidator.event(
      "policy_metadata_refresh_required",
      frame("policy_metadata_refresh_required", {
        connection_id: OTHER,
        object_schema_epochs: [epochOf("public", "users")],
      })
    );
    await vi.advanceTimersByTimeAsync(300);
    expect(reads.usersDetail).toBe(0);
  });

  it("collapses two frames inside 250 ms to one refetch", async () => {
    const invalidator = createInvalidator(client, WS);
    const event = frame("schema_changed", { schema_name: "public", table_name: "users" });
    invalidator.event("schema_changed", event);
    await vi.advanceTimersByTimeAsync(100);
    invalidator.event("schema_changed", event);
    await vi.advanceTimersByTimeAsync(300);
    expect(reads.publicList).toBe(1);
  });
});
