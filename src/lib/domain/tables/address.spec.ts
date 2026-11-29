import { describe, expect, it } from "vitest";
import { primaryKeyOf } from "#lib/testing/api/fixtures/tables.ts";
import { baseEpochs, rowAddress, rowIdentity } from "./address";

describe("rowAddress (D8)", () => {
  it("uses the path routes for a bigint key read as a string, with pk_column", () => {
    expect(rowAddress(["id"], { id: "9007199254740993", email: "a" }, [])).toEqual({
      kind: "path",
      pkColumn: "id",
      pkValue: "9007199254740993",
    });
    expect(rowAddress(["id"], { id: 42 }, [])).toEqual({
      kind: "path",
      pkColumn: "id",
      pkValue: "42",
    });
  });

  it("uses the body routes for a key containing a slash or equal to lock", () => {
    expect(rowAddress(["sku"], { sku: "A/1" }, [])).toEqual({ kind: "body", pk: { sku: "A/1" } });
    expect(rowAddress(["sku"], { sku: "lock" }, [])).toEqual({ kind: "body", pk: { sku: "lock" } });
    expect(rowAddress(["sku"], { sku: "" }, [])).toEqual({ kind: "body", pk: { sku: "" } });
  });

  it("uses the body routes for a composite key with a slash, with every key column", () => {
    expect(rowAddress(["order_id", "sku"], { order_id: "10", sku: "A/1", qty: 2 }, [])).toEqual({
      kind: "body",
      pk: { order_id: "10", sku: "A/1" },
    });
  });

  it("gives no address with no key or a masked key column", () => {
    expect(rowAddress([], { id: "1" }, [])).toEqual({ kind: "none", reason: "no_primary_key" });
    expect(rowAddress(["account_no"], { account_no: "••••••" }, ["account_no"])).toEqual({
      kind: "none",
      reason: "masked_key",
    });
  });
});

describe("an interval key (task 47)", () => {
  it("has a null lock key, so no presence, yet the edit still has an address", () => {
    // `rows/query` answers `null` for an interval key: it cannot be coerced back from its wire
    // form. The row is still editable, guarded by `row_version` and the server's `ROW_LOCKED`.
    expect(rowAddress(["span"], { span: "P1D" }, [])).toEqual({
      kind: "path",
      pkColumn: "span",
      pkValue: "P1D",
    });
    expect(rowIdentity(null, ["span"], { span: "P1D" })).toBe('row:["P1D"]');
  });
});

describe("rowIdentity (D7)", () => {
  it("is the server's lock key when there is one", () => {
    expect(rowIdentity("42", ["id"], { id: "42" })).toBe("lock:42");
  });

  it("falls back to the key values for a null lock key, apart from any lock key", () => {
    const fallback = rowIdentity(null, ["id"], { id: "P1D" });
    expect(fallback).toBe('row:["P1D"]');
    expect(fallback).not.toBe(rowIdentity('["P1D"]', ["id"], { id: "P1D" }));
  });

  it("uses the whole row for a table with no key", () => {
    expect(rowIdentity(null, [], { a: 1 })).toBe('row:{"a":1}');
  });
});

describe("baseEpochs (D9)", () => {
  it("sends the schema epoch and this table's epoch", () => {
    expect(baseEpochs(primaryKeyOf("users"), "public", "users")).toEqual({
      base_schema_epoch: 7,
      base_table_epoch: 3,
    });
  });

  it("leaves the table epoch out when the table has none", () => {
    expect(baseEpochs(primaryKeyOf("events"), "public", "events")).toEqual({
      base_schema_epoch: 7,
    });
  });

  it("does not take another table's or schema's epoch", () => {
    const pk = primaryKeyOf("users");
    expect(baseEpochs(pk, "sales", "users")).toEqual({ base_schema_epoch: 7 });
    expect(baseEpochs(pk, "public", "accounts")).toEqual({ base_schema_epoch: 7 });
  });
});
