import { describe, expect, it, vi } from "vitest";
import type { SchemaSnapshotOutput } from "#lib/api/index.ts";
import { buildGraph, DiagramLayout, elkGraphOf, matching, placementOf } from "./layout.ts";

// Phase 5 task 24 (D6): the graph from the snapshot, in list order, with self edges, cycles and
// stubs, and the worker's life: the newest answer wins and destroy terminates it.

type Table = SchemaSnapshotOutput["tables"][number];
const table = (name: string, extra: Partial<Table> = {}): Table => ({
  name,
  schema: "public",
  kind: "table",
  primary_key: ["id"],
  foreign_keys: [],
  ...extra,
});
const fk = (name: string | null, columns: string[], ref_table: string, ref_schema = "public") => ({
  name,
  columns,
  ref_columns: ["id"],
  ref_schema,
  ref_table,
});

const snapshot: SchemaSnapshotOutput = {
  database: "app",
  enums: [],
  extensions: [],
  pg_version: "16",
  schemas: ["public", "sales"],
  sequences: [],
  tables: [
    table("users"),
    table("employees", { foreign_keys: [fk("employees_manager_fk", ["manager_id"], "employees")] }),
    table("a", { foreign_keys: [fk("a_b_fk", ["b_id"], "b")] }),
    table("b", { foreign_keys: [fk(null, ["a_id"], "a")] }),
    table("orders", {
      foreign_keys: [
        fk("orders_user_fk", ["user_id"], "users"),
        fk("orders_customer_fk", ["customer_id"], "customers", "sales"),
      ],
    }),
    table("active_users", { kind: "view", primary_key: [] }),
    table("orders_2026", { partition_of: { schema: "public", name: "orders" } }),
    table("invoices", { schema: "sales" }),
  ],
};

describe("buildGraph", () => {
  it("orders the nodes as the list does, then the rest by name, without other schemas or partitions", () => {
    const graph = buildGraph(snapshot, "public", ["orders", "users"]);
    expect(graph.nodes.map((n) => n.id)).toEqual([
      "public.orders",
      "public.users",
      "public.a",
      "public.active_users",
      "public.b",
      "public.employees",
      "sales.customers",
    ]);
  });

  it("draws self references and cycles, and ends a foreign key into another schema at a stub", () => {
    const graph = buildGraph(snapshot, "public", []);
    expect(graph.edges).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ source: "public.employees", target: "public.employees" }),
        expect.objectContaining({ source: "public.a", target: "public.b", label: "a_b_fk" }),
        expect.objectContaining({ source: "public.b", target: "public.a", label: "a_id" }),
        expect.objectContaining({ source: "public.orders", target: "sales.customers" }),
      ])
    );
    const stub = graph.nodes.find((n) => n.id === "sales.customers");
    expect(stub).toMatchObject({ kind: "stub", schema: "sales", name: "customers", keys: [] });
  });

  it("marks key columns, and a filtered-out target becomes a stub", () => {
    const graph = buildGraph(snapshot, "public", [], "ORD");
    expect(graph.nodes.map((n) => n.id)).toEqual([
      "public.orders",
      "public.users",
      "sales.customers",
    ]);
    expect(graph.nodes[0]!.keys).toEqual([
      { name: "id", primary: true, foreign: false },
      { name: "user_id", primary: false, foreign: true },
      { name: "customer_id", primary: false, foreign: true },
    ]);
    expect(graph.nodes[1]!.kind).toBe("stub");
  });

  it("shows six key columns and counts the rest", () => {
    const columns = Array.from({ length: 9 }, (_, i) => `k${i}`);
    const wide = { ...snapshot, tables: [table("wide", { primary_key: columns })] };
    const [node] = buildGraph(wide, "public", []).nodes;
    expect(node!.keys).toHaveLength(6);
    expect(node!.moreKeys).toBe(3);
  });

  it("filters by a case-insensitive part of the name", () => {
    expect(matching(snapshot.tables, " user ").map((t) => t.name)).toEqual([
      "users",
      "active_users",
    ]);
  });
});

describe("elkGraphOf", () => {
  it("gives ELK every node's size and every edge", () => {
    const graph = buildGraph(snapshot, "public", []);
    const elk = elkGraphOf(graph);
    expect(elk.layoutOptions?.["elk.algorithm"]).toBe("layered");
    expect(elk.children).toHaveLength(graph.nodes.length);
    expect(elk.edges).toHaveLength(graph.edges.length);
  });
});

describe("placementOf", () => {
  it("keeps each node's corner and each edge's route through its bends", () => {
    expect(
      placementOf({
        id: "root",
        children: [{ id: "a", x: 10, y: 20 }, { id: "b" }],
        edges: [
          {
            id: "e",
            sources: ["a"],
            targets: ["b"],
            sections: [
              {
                id: "s",
                startPoint: { x: 1, y: 1 },
                bendPoints: [{ x: 5, y: 1 }],
                endPoint: { x: 5, y: 9 },
              },
            ],
          },
          { id: "unrouted", sources: ["a"], targets: ["b"] },
        ],
      })
    ).toEqual({
      nodes: { a: { x: 10, y: 20 }, b: { x: 0, y: 0 } },
      edges: {
        e: [
          { x: 1, y: 1 },
          { x: 5, y: 1 },
          { x: 5, y: 9 },
        ],
      },
    });
  });
});

/** A worker that answers each request when told to. */
function fakeWorker() {
  const posted: { id: number }[] = [];
  const worker = {
    onmessage: null as ((e: MessageEvent) => void) | null,
    onerror: null as ((e: ErrorEvent) => void) | null,
    postMessage: vi.fn((m: { id: number }) => posted.push(m)),
    terminate: vi.fn(),
  };
  const answer = (data: unknown) => worker.onmessage?.({ data } as MessageEvent);
  return { worker, posted, answer };
}

describe("DiagramLayout", () => {
  const graph = buildGraph(snapshot, "public", []);

  it("creates the worker on the first run and keeps only the newest answer", async () => {
    const fake = fakeWorker();
    const create = vi.fn(() => fake.worker as unknown as Worker);
    const layout = new DiagramLayout(create);
    expect(create).not.toHaveBeenCalled();
    const first = layout.run(graph);
    const second = layout.run(graph);
    expect(create).toHaveBeenCalledTimes(1);
    expect(fake.posted[0]).toEqual({ id: 0, cmd: "register", algorithms: ["layered"] });
    let firstSettled = false;
    void first.then(() => (firstSettled = true));
    fake.answer({
      id: fake.posted[1]!.id,
      data: { id: "root", children: [{ id: "public.users", x: 1, y: 2 }] },
    });
    fake.answer({
      id: fake.posted[2]!.id,
      data: { id: "root", children: [{ id: "public.users", x: 3, y: 4 }] },
    });
    await expect(second).resolves.toEqual({ nodes: { "public.users": { x: 3, y: 4 } }, edges: {} });
    expect(firstSettled).toBe(false);
  });

  it("rejects on the worker's error answer, and terminates on destroy", async () => {
    const fake = fakeWorker();
    const layout = new DiagramLayout(() => fake.worker as unknown as Worker);
    const run = layout.run(graph);
    fake.answer({ id: fake.posted[1]!.id, error: { message: "bad graph" } });
    await expect(run).rejects.toThrow("bad graph");
    layout.destroy();
    expect(fake.worker.terminate).toHaveBeenCalledTimes(1);
  });

  it("needs no worker for an empty graph", async () => {
    const create = vi.fn();
    await expect(new DiagramLayout(create).run({ nodes: [], edges: [] })).resolves.toEqual({
      nodes: {},
      edges: {},
    });
    expect(create).not.toHaveBeenCalled();
  });
});
