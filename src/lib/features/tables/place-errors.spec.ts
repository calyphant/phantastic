import { describe, expect, it } from "vitest";
import type { TableRefusal } from "#lib/api/index.ts";
import { column } from "#lib/testing/api/fixtures/tables.ts";
import { placeErrors, type TableShape } from "./place-errors.ts";

// Phase 4 task 41: every family of refusal lands where spreadsheet.md says.

const table: TableShape = {
  columns: [
    column("id", "bigint"),
    column("qty", "integer"),
    column("buyer_id", "bigint"),
    column("note", "text"),
  ],
  checks: [
    { name: "qty_positive", sqltext: "CHECK ((qty > 0))" },
    { name: "posint_check", sqltext: "CHECK ((VALUE > 0))" },
  ],
  foreignKeys: [
    {
      name: "buyer_fk",
      columns: ["buyer_id"],
      ref_columns: ["id"],
      ref_schema: "public",
      ref_table: "users",
    },
  ],
};

const constraint = (
  detail: Partial<Extract<TableRefusal, { kind: "constraint" }>["detail"]>
): TableRefusal => ({
  kind: "constraint",
  detail: { code: "CHECK_VIOLATION", message: "m", table: "orders", ...detail },
});

describe("placeErrors", () => {
  it("puts INVALID_VALUE on its column, with expected in the words", () => {
    const placed = placeErrors(
      { kind: "invalid_value", column: "qty", expected: "a whole number" },
      table
    );
    expect(placed.fields.qty).toContain("a whole number");
    expect(placed.panel).toEqual([]);
  });

  it("puts a CHECK_VIOLATION on its one column", () => {
    const placed = placeErrors(constraint({ constraint: "qty_positive", columns: ["qty"] }), table);
    expect(Object.keys(placed.fields)).toEqual(["qty"]);
    expect(placed.fields.qty).toContain("qty_positive");
  });

  it("puts a domain check (columns null) on the matching rule, else the panel top", () => {
    expect(
      placeErrors(
        constraint({ constraint: "posint_check", columns: null, domain: "posint" }),
        table
      ).rules
    ).toEqual({
      posint_check: expect.stringContaining("posint"),
    });
    const unnamed = placeErrors(constraint({ constraint: null, columns: [] }), table);
    expect(unnamed.panel).toHaveLength(1);
  });

  it("puts NOT_NULL, VALUE_TOO_LONG and UNIQUE on their columns", () => {
    expect(
      placeErrors(
        constraint({ code: "NOT_NULL_VIOLATION", columns: ["note"], constraint: null }),
        table
      ).fields.note
    ).toBe("This column needs a value.");
    expect(
      placeErrors(
        constraint({ code: "VALUE_TOO_LONG", columns: ["note"], constraint: null }),
        table
      ).fields.note
    ).toContain("longer");
    expect(
      placeErrors(
        constraint({ code: "UNIQUE_VIOLATION", columns: ["note"], constraint: "note_key" }),
        table
      ).fields.note
    ).toContain("note_key");
  });

  it("puts an insert foreign key on its column, and an update one on the key's columns", () => {
    const insert = placeErrors(
      {
        kind: "foreign_key",
        code: "INSERT_FK_VIOLATION",
        constraint: "buyer_fk",
        column: "buyer_id",
      },
      table
    );
    expect(Object.keys(insert.fields)).toEqual(["buyer_id"]);
    const update = placeErrors(
      { kind: "foreign_key", code: "UPDATE_FK_VIOLATION", constraint: "buyer_fk", column: null },
      table
    );
    expect(Object.keys(update.fields)).toEqual(["buyer_id"]);
    const unknown = placeErrors(
      { kind: "foreign_key", code: "UPDATE_FK_VIOLATION", constraint: "gone_fk", column: null },
      table
    );
    expect(unknown.panel).toHaveLength(1);
  });

  it("puts a 413 at the panel top", () => {
    expect(placeErrors({ kind: "too_large" }, table)).toMatchObject({
      panel: [expect.stringContaining("1 MiB")],
      fields: {},
    });
  });

  it("holds Save for Retry-After on a 429", () => {
    expect(placeErrors({ kind: "rate_limited", retryAfter: 3 }, table)).toMatchObject({
      retryAfter: 3,
    });
    expect(placeErrors({ kind: "rate_limited", retryAfter: null }, table).retryAfter).toBe(30);
  });

  it("refetches the key and forgets rows on PK_MISMATCH and NO_PRIMARY_KEY (D18)", () => {
    expect(placeErrors({ kind: "pk_mismatch", expectedColumns: ["id"] }, table).actions).toEqual([
      "refetch_pk",
      "forget_rows",
    ]);
    expect(placeErrors({ kind: "no_primary_key" }, table).actions).toEqual([
      "refetch_pk",
      "forget_rows",
    ]);
  });

  it("refetches the structure and keeps the draft on COLUMN_NOT_WRITABLE and UNKNOWN_COLUMN (D18)", () => {
    expect(placeErrors({ kind: "not_writable", column: "qty" }, table)).toMatchObject({
      fields: { qty: expect.any(String) },
      actions: ["refetch_structure"],
    });
    expect(placeErrors({ kind: "unknown_column", column: "gone" }, table).actions).toEqual([
      "refetch_structure",
    ]);
  });

  it("marks writes stale on STALE_SCHEMA and refetches the connection on a database refusal", () => {
    expect(placeErrors({ kind: "stale_schema" }, table).actions).toEqual(["mark_stale"]);
    for (const kind of ["missing_grant", "rls_violation"] as const) {
      expect(placeErrors({ kind }, table)).toMatchObject({
        panel: [expect.any(String)],
        actions: ["refetch_connection"],
      });
    }
  });
});
