import { describe, expect, it } from "vitest";
import {
  countDependencyItems,
  dependencyRows,
  filterRows,
  formatCell,
  graphEdgeRows,
  graphNodeRows,
  humanizeLabel,
  inferObjectKind,
  keyValueRows,
  projectSchemaRows,
  sourceMappingRows,
  statusForValue,
  summarizeValue,
} from "./simulation-inspect";

describe("simulation-inspect", () => {
  it("formats cells without throwing on circular values", () => {
    expect(formatCell("hello")).toBe("hello");
    expect(formatCell(42)).toBe("42");
    expect(formatCell(true)).toBe("true");
    expect(formatCell(null)).toBe("null");
    expect(formatCell({ a: 1 })).toBe('{"a":1}');
    const circular: Record<string, unknown> = {};
    circular.self = circular;
    expect(formatCell(circular)).toBe("[object Object]");
  });

  it("infers kinds and summarizes projected objects", () => {
    expect(inferObjectKind({ kind: "table" })).toBe("table");
    expect(inferObjectKind({ target_kind: "column" })).toBe("column");
    expect(inferObjectKind([1, 2])).toBe("list");
    expect(inferObjectKind("x")).toBe("string");
    expect(summarizeValue({})).toBe("Empty object");
    expect(summarizeValue([])).toBe("Empty list");
    const rows = projectSchemaRows({ "public.users": { kind: "table", columns: 3 } });
    expect(rows).toHaveLength(1);
    expect(rows[0].name).toBe("public.users");
    expect(rows[0].kind).toBe("table");
    expect(rows[0].summary).toContain("2 field(s)");
  });

  it("labels source mappings for string, object, and opaque items", () => {
    const rows = sourceMappingRows([
      "public.users",
      { object_name: "public.orders", migration_id: "mig-1", version: "v3" },
      42,
    ]);
    expect(rows).toHaveLength(3);
    expect(rows[0].object).toBe("public.users");
    expect(rows[1].object).toBe("public.orders");
    expect(rows[1].source).toBe("mig-1");
    expect(rows[2].object).toBe("#3");
  });

  it("classifies key-value statuses", () => {
    expect(statusForValue(true)).toBe("pass");
    expect(statusForValue(false)).toBe("fail");
    // Strings stay neutral: the contract never defines what prose values
    // mean for these fields, so no pass/fail is inferred from them.
    expect(statusForValue("partial")).toBe("neutral");
    expect(statusForValue("low")).toBe("neutral");
    expect(statusForValue("full")).toBe("neutral");
    expect(statusForValue("failed")).toBe("neutral");
    expect(statusForValue("something-else")).toBe("neutral");
    expect(statusForValue({ nested: true })).toBe("neutral");
    // Empty issue lists are the good state; non-empty needs attention.
    expect(statusForValue([])).toBe("pass");
    expect(statusForValue(["SQL_PARSE"])).toBe("warn");
    // Negative-polarity flags: false/absent is good, true is bad.
    expect(statusForValue(false, "unsupported_sql_present")).toBe("pass");
    expect(statusForValue(true, "unsupported_sql_present")).toBe("fail");
    expect(statusForValue(false, "uncertain_state_present")).toBe("pass");
    expect(statusForValue(true, "uncertain_state_present")).toBe("fail");
    expect(statusForValue(false, "unsupported_or_uncertain_state")).toBe("pass");
    expect(statusForValue(true, "unsupported_or_uncertain_state")).toBe("fail");
    // Positive keys keep the default polarity.
    expect(statusForValue(true, "complete")).toBe("pass");
    expect(statusForValue(false, "complete")).toBe("fail");
    const rows = keyValueRows({ ok: true, broken: "failed" });
    expect(rows.find((r) => r.key === "ok")?.status).toBe("pass");
    expect(rows.find((r) => r.key === "broken")?.status).toBe("neutral");
  });

  it("marks a fully-complete projection breakdown as all-pass", () => {
    const rows = keyValueRows({
      complete: true,
      unsupported_sql_present: false,
      uncertain_state_present: false,
      reason_codes: [],
    });
    for (const row of rows) {
      expect(row.status).toBe("pass");
    }
    const bad = keyValueRows({
      complete: false,
      unsupported_sql_present: true,
      uncertain_state_present: true,
      reason_codes: ["SQL_PARSE"],
    });
    expect(bad.find((r) => r.key === "complete")?.status).toBe("fail");
    expect(bad.find((r) => r.key === "unsupported_sql_present")?.status).toBe("fail");
    expect(bad.find((r) => r.key === "uncertain_state_present")?.status).toBe("fail");
    expect(bad.find((r) => r.key === "reason_codes")?.status).toBe("warn");
  });

  it("normalizes dependency graphs from arrays, strings, and maps", () => {
    const rows = dependencyRows({
      "public.orders": ["public.users", { name: "public.items" }],
      "public.users": "public.audit",
      empty: [],
      none: null,
    });
    expect(rows).toHaveLength(4);
    expect(rows[0].dependencies).toEqual(["public.users", "public.items"]);
    expect(rows[1].dependencies).toEqual(["public.audit"]);
    expect(rows[2].dependencies).toEqual([]);
    expect(rows[3].dependencies).toEqual([]);
  });

  it("groups edge-list dependency graphs by source", () => {
    const rows = dependencyRows([
      { source: "public.orders", target: "public.users" },
      { from: "public.orders", to: "public.items" },
      ["public.items", "public.audit"],
      { source: "public.orders", target: "public.users" },
    ]);
    expect(rows).toHaveLength(2);
    expect(rows[0].node).toBe("public.orders");
    expect(rows[0].dependencies).toEqual(["public.users", "public.items"]);
    expect(rows[1].node).toBe("public.items");
    expect(rows[1].dependencies).toEqual(["public.audit"]);
  });

  it("unwraps single-key edge wrappers and never drops unparseable items", () => {
    expect(dependencyRows({ edges: [{ source: "a", target: "b" }] })).toEqual([
      { node: "a", dependencies: ["b"] },
    ]);
    const rows = dependencyRows([42, null, "just-a-label"]);
    expect(rows).toHaveLength(2);
    expect(rows[0].dependencies).toEqual(["42"]);
    expect(rows[1].dependencies).toEqual(["just-a-label"]);
  });

  it("returns no rows for non-graph dependency values", () => {
    expect(dependencyRows(null)).toEqual([]);
    expect(dependencyRows(undefined)).toEqual([]);
    expect(dependencyRows([])).toEqual([]);
    expect(dependencyRows({})).toEqual([]);
  });

  it("renders primitive dependency payloads as a single row", () => {
    expect(dependencyRows("none")).toEqual([{ node: "dependency_graph", dependencies: ["none"] }]);
    expect(dependencyRows(0)).toEqual([{ node: "dependency_graph", dependencies: ["0"] }]);
    expect(dependencyRows(false)).toEqual([{ node: "dependency_graph", dependencies: ["false"] }]);
  });

  it("renders nodes/edges dependency graphs as node and edge rows", () => {
    const graph = {
      nodes: [
        {
          id: "object:table:public::users",
          kind: "table",
          label: "table:public::users",
          object_ref: { kind: "table", name: "users", schema_name: "public" },
          migration_id: null,
        },
        {
          id: "object:column:public:users:id",
          kind: "column",
          label: "column:public:users:id",
          object_ref: { kind: "column", name: "id", schema_name: "public" },
          migration_id: "mig-1",
        },
      ],
      edges: [
        {
          from_node_id: "object:column:public:users:id",
          to_node_id: "object:table:public::users",
          relationship: "primary_key_references_column",
          migration_id: null,
        },
        {
          from_node_id: "object:column:public:users:id",
          to_node_id: "object:missing:node",
          relationship: "index_references_column",
          migration_id: null,
        },
      ],
    };
    const nodes = graphNodeRows(graph);
    expect(nodes).toHaveLength(2);
    expect(nodes[0]).toEqual({
      id: "object:table:public::users",
      label: "table:public::users",
      kind: "table",
      migration: "—",
    });
    expect(nodes[1].migration).toBe("mig-1");
    const edges = graphEdgeRows(graph);
    expect(edges).toHaveLength(2);
    expect(edges[0]).toEqual({
      from: "object:column:public:users:id",
      fromLabel: "column:public:users:id",
      relationship: "primary_key_references_column",
      to: "object:table:public::users",
      toLabel: "table:public::users",
    });
    // Unknown endpoint ids fall back to the raw id.
    expect(edges[1].toLabel).toBe("object:missing:node");
    expect(countDependencyItems(graph)).toBe(4);
  });

  it("counts generic dependency graphs by row", () => {
    expect(countDependencyItems({ a: ["b"] })).toBe(1);
    expect(countDependencyItems({})).toBe(0);
    expect(countDependencyItems(null)).toBe(0);
    expect(graphNodeRows({})).toEqual([]);
    expect(graphEdgeRows({ nodes: [] })).toEqual([]);
  });

  it("humanizes machine strings for display", () => {
    expect(humanizeLabel("rolled_back")).toBe("Rolled back");
    expect(humanizeLabel("foreign_key_references_local_column")).toBe(
      "Foreign key references local column"
    );
    expect(humanizeLabel("full")).toBe("Full");
    expect(humanizeLabel("")).toBe("—");
    expect(humanizeLabel(42)).toBe("42");
  });

  it("filters rows by free text", () => {
    const rows = keyValueRows({ users_check: "pass", orders_check: "fail" });
    expect(filterRows(rows, "")).toHaveLength(2);
    expect(filterRows(rows, "users")).toHaveLength(1);
    expect(filterRows(rows, "no-match")).toHaveLength(0);
  });
});
