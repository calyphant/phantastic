import { describe, expect, it } from "vitest";
import { can, connectionAccess } from "#lib/domain/access/can.ts";
import {
  readOnlyConnection,
  readWriteConnection,
  unverifiedConnection,
} from "#lib/testing/api/fixtures/connections.ts";
import { column, tableDetails } from "#lib/testing/api/fixtures/tables.ts";
import {
  BODY_LIMIT,
  encodeFilter,
  filterForCell,
  likeContains,
  filterOperators,
  fitsBody,
  gridBlocker,
  stableSort,
  type GridBlockerInput,
} from "./grid";

describe("stableSort (D5)", () => {
  it("adds every key column ascending after the person's sort", () => {
    expect(stableSort([{ column: "email", direction: "desc" }], ["order_id", "sku"])).toEqual([
      { column: "email", direction: "desc" },
      { column: "order_id", direction: "asc" },
      { column: "sku", direction: "asc" },
    ]);
  });

  it("sorts by the key alone with no sort, and keeps a key the person sorts by", () => {
    expect(stableSort([], ["id"])).toEqual([{ column: "id", direction: "asc" }]);
    expect(stableSort([{ column: "id", direction: "desc" }], ["id"])).toEqual([
      { column: "id", direction: "desc" },
    ]);
    expect(stableSort([{ column: "note" }], [])).toEqual([{ column: "note", direction: "asc" }]);
  });
});

describe("filters (D6)", () => {
  const during = column("during", "tstzrange", { type_kind: "range" });
  const ids = column("id", "bigint", { nullable: false });

  it("gives a range and a multirange column no operators", () => {
    expect(filterOperators(during, false)).toEqual([]);
    expect(filterOperators(column("m", "int4multirange", { type_kind: "other" }), false)).toEqual(
      []
    );
  });

  it("gives a masked column no operators", () => {
    expect(filterOperators(column("ssn", "text"), true)).toEqual([]);
    expect(encodeFilter(column("ssn", "text"), "eq", "1", true)).toEqual({
      ok: false,
      reason: "no_operator",
    });
  });

  it("offers the null checks only on a nullable column", () => {
    expect(filterOperators(ids, false)).not.toContain("is_null");
    expect(filterOperators(column("age", "integer"), false)).toContain("is_null");
  });

  it("encodes in with a list of bigint strings", () => {
    expect(encodeFilter(ids, "in", ["41", "9007199254740993"])).toEqual({
      ok: true,
      filter: { column: "id", operator: "in", value: ["41", "9007199254740993"] },
    });
    expect(encodeFilter(ids, "in", ["41", "x"])).toEqual({ ok: false, reason: "not_an_integer" });
    expect(encodeFilter(ids, "in", [])).toEqual({ ok: false, reason: "empty_list" });
  });

  it("takes like on any column as typed, and comparisons in the column's encoding", () => {
    expect(encodeFilter(ids, "ilike", "90%")).toEqual({
      ok: true,
      filter: { column: "id", operator: "ilike", value: "90%" },
    });
    expect(encodeFilter(column("n", "integer"), "gt", "5")).toEqual({
      ok: true,
      filter: { column: "n", operator: "gt", value: 5 },
    });
    expect(encodeFilter(column("n", "integer"), "is_null", undefined)).toEqual({
      ok: true,
      filter: { column: "n", operator: "is_null" },
    });
  });
});

describe("gridBlocker (D25)", () => {
  const writable = can("rows.write", {
    role: "owner",
    connection: connectionAccess(readWriteConnection),
  });
  const base: GridBlockerInput = {
    pkColumns: ["id"],
    sensitive: [],
    detail: tableDetails.users,
    write: writable,
  };

  it("lets a keyed, writable table write", () => {
    expect(gridBlocker(base)).toBeNull();
  });

  it("names each reason in its precedence order", () => {
    const viewer = can("rows.write", {
      role: "viewer",
      connection: connectionAccess(readWriteConnection),
    });
    // Every reason at once: the first wins.
    expect(
      gridBlocker({
        ...base,
        pkColumns: [],
        sensitive: ["id"],
        detail: tableDetails.active_users,
        write: viewer,
      })
    ).toEqual({ reason: "no_primary_key" });
    expect(
      gridBlocker({ ...base, sensitive: ["id"], detail: tableDetails.active_users, write: viewer })
    ).toEqual({ reason: "masked_key" });
    expect(gridBlocker({ ...base, detail: tableDetails.active_users, write: viewer })).toEqual({
      reason: "not_updatable",
    });
    expect(gridBlocker({ ...base, write: viewer })).toMatchObject({
      reason: "access",
      blocker: { code: "role_required" },
    });
  });

  it("names a read-only connection and unverified access apart", () => {
    const readOnly = can("rows.write", {
      role: "owner",
      connection: connectionAccess(readOnlyConnection),
    });
    const unverified = can("rows.write", {
      role: "owner",
      connection: connectionAccess(unverifiedConnection),
    });
    expect(gridBlocker({ ...base, write: readOnly })).toMatchObject({
      blocker: { code: "read_only_connection" },
    });
    expect(gridBlocker({ ...base, write: unverified })).toMatchObject({
      blocker: { code: "access_unverified" },
    });
  });

  it("names a guest", () => {
    expect(
      gridBlocker({ ...base, write: can("rows.write", { role: null, guest: true }) })
    ).toMatchObject({
      blocker: { code: "guest" },
    });
  });
});

describe("fitsBody", () => {
  // `JSON.stringify` of a string adds two quotes, so the text is two bytes short of the cap.
  const exactly = "a".repeat(BODY_LIMIT - 2);

  it("accepts a body of exactly 1 MiB and refuses one byte more", () => {
    expect(fitsBody(exactly)).toBe(true);
    expect(fitsBody(`${exactly}a`)).toBe(false);
  });

  it("counts UTF-8 bytes, not characters", () => {
    expect(fitsBody("é".repeat((BODY_LIMIT - 2) / 2))).toBe(true);
    expect(fitsBody("é".repeat((BODY_LIMIT - 2) / 2 + 1))).toBe(false);
  });
});

describe("filterForCell", () => {
  it("filters on a cell's value as the column reads it, and on NULL with is_null", () => {
    expect(filterForCell(column("id", "bigint"), "9007199254740993", false)).toEqual({
      column: "id",
      operator: "eq",
      value: "9007199254740993",
    });
    expect(filterForCell(column("age", "integer"), 36, false)).toEqual({
      column: "age",
      operator: "eq",
      value: 36,
    });
    expect(filterForCell(column("age", "integer"), null, false)).toEqual({
      column: "age",
      operator: "is_null",
    });
  });

  it("offers nothing for a masked column, a range, or NULL where the column cannot be null", () => {
    expect(filterForCell(column("ssn", "text"), "••••••", true)).toBeNull();
    expect(filterForCell(column("during", "tstzrange"), "[1,2)", false)).toBeNull();
    expect(filterForCell(column("email", "text", { nullable: false }), null, false)).toBeNull();
  });
});

describe("likeContains", () => {
  it("matches the typed text anywhere, with LIKE's wildcards and escape taken literally", () => {
    expect(likeContains("ada")).toBe("%ada%");
    expect(likeContains("a_b")).toBe("%a\\_b%");
    expect(likeContains("50%")).toBe("%50\\%%");
    expect(likeContains("c:\\temp")).toBe("%c:\\\\temp%");
  });
});
