import { describe, expect, it } from "vitest";
import { BODY_LIMIT } from "#lib/domain/tables/grid.ts";
import {
  BULK_DELETE_CAP,
  BULK_UPDATE_CAP,
  bulkDeleteBody,
  bulkLimit,
  bulkUpdateBody,
} from "./bulk-body.ts";

// Phase 4 task 53 (D16, D17): the exact bodies for a one-column and a composite key, and the caps.

const users = [
  { id: "1", email: "ada@example.com", ssn: "••••••", age: 36 },
  { id: "9007199254740993", email: "grace@example.com", ssn: "••••••", age: null },
];
const lines = [
  { order_id: "10", sku: "A/1", qty: 2 },
  { order_id: "10", sku: "B", qty: 1 },
];

describe("bulk bodies", () => {
  it("deletes by pk_column and pk_values, or by whole keys for a composite key", () => {
    expect(bulkDeleteBody(["id"], users)).toEqual({
      pk_column: "id",
      pk_values: ["1", "9007199254740993"],
    });
    expect(bulkDeleteBody(["order_id", "sku"], lines)).toEqual({
      pks: [
        { order_id: "10", sku: "A/1" },
        { order_id: "10", sku: "B" },
      ],
    });
  });

  it("updates with the key, the values and the row as read without masked columns", () => {
    expect(bulkUpdateBody(["id"], users, { age: 40 }, ["ssn"])).toEqual({
      pk_column: "id",
      rows: [
        {
          id: "1",
          age: 40,
          __version__: { id: "1", email: "ada@example.com", age: 36 },
        },
        {
          id: "9007199254740993",
          age: 40,
          __version__: { id: "9007199254740993", email: "grace@example.com", age: null },
        },
      ],
    });
    const composite = bulkUpdateBody(["order_id", "sku"], lines, { qty: 5 }, []);
    expect(composite.pk_columns).toEqual(["order_id", "sku"]);
    expect(composite.pk_column).toBeUndefined();
    // Every key column is in every row.
    for (const row of composite.rows) expect(row).toMatchObject({ order_id: "10", qty: 5 });
    expect(composite.rows.map((row) => row.sku)).toEqual(["A/1", "B"]);
  });

  it("refuses more rows than the route takes, and a body over 1 MiB", () => {
    const many = Array.from({ length: BULK_UPDATE_CAP + 1 }, (_, i) => ({ id: String(i) }));
    expect(bulkLimit(bulkUpdateBody(["id"], many, { age: 1 }, []), BULK_UPDATE_CAP)).toBe(
      "too_many"
    );
    expect(bulkLimit(bulkDeleteBody(["id"], many), BULK_DELETE_CAP)).toBeNull();
    const big = "x".repeat(BODY_LIMIT / 4);
    const wide = Array.from({ length: 5 }, (_, i) => ({ id: String(i), note: big }));
    expect(bulkLimit(bulkUpdateBody(["id"], wide, { age: 1 }, []), BULK_UPDATE_CAP)).toBe(
      "too_large"
    );
  });
});
