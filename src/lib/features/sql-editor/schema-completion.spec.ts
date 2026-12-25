import { describe, expect, it } from "vitest";
import { snapshotToSqlNamespace } from "./schema-completion.svelte.ts";

describe("snapshotToSqlNamespace", () => {
  it("extracts table and column names into a CodeMirror SQLNamespace", () => {
    const ns = snapshotToSqlNamespace({
      tables: [
        { table_name: "users", columns: [{ column_name: "id" }, { column_name: "email" }] },
        { name: "orders", columns: [{ name: "total" }] },
      ],
    });
    expect(ns).toEqual({
      users: ["id", "email"],
      orders: ["total"],
    });
  });

  it("degrades quietly to undefined on empty or invalid snapshot shapes", () => {
    expect(snapshotToSqlNamespace(null)).toBeUndefined();
    expect(snapshotToSqlNamespace({})).toBeUndefined();
    expect(snapshotToSqlNamespace({ tables: [] })).toBeUndefined();
  });
});
