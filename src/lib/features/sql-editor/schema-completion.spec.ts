import { describe, expect, it } from "vitest";
import type { SchemaSnapshotOutput } from "#lib/api/index.ts";
import { snapshotToSqlNamespace } from "./schema-completion.svelte.ts";

function makeSnapshot(tables: SchemaSnapshotOutput["tables"]): SchemaSnapshotOutput {
  return {
    database: "app",
    pg_version: "16.0",
    schemas: ["public"],
    sequences: [],
    extensions: [],
    enums: [],
    tables,
  };
}

describe("snapshotToSqlNamespace", () => {
  it("extracts table and column names into a CodeMirror SQLNamespace", () => {
    const ns = snapshotToSqlNamespace(
      makeSnapshot([
        {
          schema: "public",
          name: "users",
          kind: "table",
          columns: [
            { name: "id", data_type: "bigint", default: null, nullable: false },
            { name: "email", data_type: "text", default: null, nullable: false },
          ],
        },
        {
          schema: "public",
          name: "orders",
          kind: "table",
          columns: [{ name: "total", data_type: "numeric", default: null, nullable: true }],
        },
      ])
    );
    expect(ns).toEqual({
      users: ["id", "email"],
      orders: ["total"],
    });
  });

  it("degrades quietly to undefined when the snapshot has no tables", () => {
    expect(snapshotToSqlNamespace(makeSnapshot([]))).toBeUndefined();
  });
});
