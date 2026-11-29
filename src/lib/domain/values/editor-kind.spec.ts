import { describe, expect, it } from "vitest";
import { column, tableDetails } from "#lib/testing/api/fixtures/tables.ts";
import { editorFor, encodingType, isComputed, writable, type EditorContext } from "./editor-kind";

// Phase 4 task 11 (D24): one row per line of spreadsheet.md "Field editors".

const context: EditorContext = {
  schema: "public",
  foreignKeys: tableDetails.line_items.foreign_keys ?? [],
  enums: [
    { name: "user_status", schema: "public", values: ["active", "suspended"] },
    { name: "Color", schema: "My Schema", values: ["red"] },
  ],
};

const kindOf = (c: Parameters<typeof editorFor>[0]) => editorFor(c, context).editor;

describe("editorFor", () => {
  it.each([
    ["boolean", { kind: "boolean" }],
    ["smallint", { kind: "integer", type: "smallint" }],
    ["integer", { kind: "integer", type: "integer" }],
    ["bigint", { kind: "integer", type: "bigint" }],
    ["real", { kind: "float" }],
    ["double precision", { kind: "float" }],
    ["text", { kind: "text", maxLength: null }],
    ["date", { kind: "date" }],
    ["interval", { kind: "interval" }],
    ["jsonb", { kind: "json", binary: true }],
    ["bytea", { kind: "bytea" }],
    ["sparsevec(5)", { kind: "sparsevec" }],
    ["inet", { kind: "address", type: "inet" }],
    ["cidr", { kind: "address", type: "cidr" }],
    ["macaddr", { kind: "address", type: "macaddr" }],
    ["money", { kind: "unchecked" }],
  ])("%s", (type, editor) => {
    expect(kindOf(column("c", type))).toEqual(editor);
  });

  it("puts a foreign key first, whatever its type", () => {
    expect(kindOf(column("buyer_id", "bigint"))).toMatchObject({
      kind: "foreign_key",
      foreignKey: { name: "line_items_buyer_fk" },
    });
  });

  it("reads numeric limits, text length and fraction digits", () => {
    expect(kindOf(column("n", "numeric(5,2)", { numeric_precision: 5, numeric_scale: 2 }))).toEqual(
      {
        kind: "numeric",
        precision: 5,
        scale: 2,
      }
    );
    expect(kindOf(column("v", "character varying(20)", { character_maximum_length: 20 }))).toEqual({
      kind: "text",
      maxLength: 20,
    });
    expect(kindOf(column("t", "timestamp(3) with time zone", { datetime_precision: 3 }))).toEqual({
      kind: "timestamp",
      zone: true,
      precision: 3,
    });
    expect(kindOf(column("t", "timestamp without time zone"))).toEqual({
      kind: "timestamp",
      zone: false,
      precision: 6,
    });
    expect(kindOf(column("t", "time with time zone", { datetime_precision: 0 }))).toEqual({
      kind: "time",
      zone: true,
      precision: 0,
    });
  });

  it("offers Generate on a uuid only when the column has no default", () => {
    expect(kindOf(column("u", "uuid"))).toEqual({ kind: "uuid", canGenerate: true });
    expect(kindOf(column("u", "uuid", { default: "gen_random_uuid()" }))).toEqual({
      kind: "uuid",
      canGenerate: false,
    });
  });

  it("matches an enum by base_type or a quoted, qualified data_type", () => {
    expect(kindOf(column("s", "user_status", { type_kind: "enum" }))).toEqual({
      kind: "enum",
      name: "user_status",
      values: ["active", "suspended"],
    });
    expect(kindOf(column("c", '"My Schema"."Color"', { type_kind: "enum" }))).toEqual({
      kind: "enum",
      name: '"My Schema"."Color"',
      values: ["red"],
    });
    expect(kindOf(column("x", "public.gone", { type_kind: "enum" }))).toMatchObject({
      kind: "enum",
      values: null,
    });
  });

  it("gives a domain over numeric(5,2) the numeric editor with its limits", () => {
    const domain = column("price", "public.price", {
      type_kind: "domain",
      base_type: "numeric(5,2)",
      numeric_precision: 5,
      numeric_scale: 2,
    });
    expect(editorFor(domain, context)).toEqual({
      editor: { kind: "numeric", precision: 5, scale: 2 },
      pgType: "numeric(5,2)",
    });
    expect(kindOf({ ...domain, base_type: null })).toEqual({ kind: "unchecked" });
  });

  it("gives a vector(3)[] a list of three-number vectors", () => {
    const vectors = column("embeddings", "vector(3)[]", {
      is_array: true,
      element_type: "vector(3)",
      base_type: "vector(3)",
    });
    expect(editorFor(vectors, context)).toEqual({
      editor: {
        kind: "array",
        element: { editor: { kind: "vector", dimensions: 3 }, pgType: "vector(3)" },
      },
      pgType: "vector(3)[]",
    });
  });

  it("reads element limits for an array of numeric(10,2)", () => {
    const prices = column("prices", "numeric(10,2)[]", {
      is_array: true,
      base_type: "numeric(10,2)",
      element_type: "numeric(10,2)",
      element_numeric_precision: 10,
      element_numeric_scale: 2,
    });
    expect(kindOf(prices)).toEqual({
      kind: "array",
      element: { editor: { kind: "numeric", precision: 10, scale: 2 }, pgType: "numeric(10,2)" },
    });
  });

  it("gives ranges their bound editor and a custom range text bounds", () => {
    expect(kindOf(column("r", "int4range", { type_kind: "range" }))).toEqual({
      kind: "range",
      boundType: "integer",
      bound: { kind: "integer", type: "integer" },
    });
    expect(kindOf(column("r", "public.floatrange", { type_kind: "range" }))).toEqual({
      kind: "range",
      boundType: null,
      bound: null,
    });
  });

  it("recognises a multirange by its name, since type_kind reports other", () => {
    expect(kindOf(column("m", "int4multirange", { type_kind: "other" }))).toEqual({
      kind: "multirange",
      range: { kind: "range", boundType: "integer", bound: { kind: "integer", type: "integer" } },
    });
  });

  it("falls a composite, a null kind and an unknown other back to plain text", () => {
    expect(kindOf(column("c", "public.address", { type_kind: "composite" }))).toEqual({
      kind: "unchecked",
    });
    expect(kindOf(column("c", "text", { type_kind: null }))).toEqual({ kind: "unchecked" });
    expect(kindOf(column("c", "anyelement", { type_kind: "other" }))).toEqual({
      kind: "unchecked",
    });
  });
});

describe("encodingType", () => {
  it("encodes a domain as its base and an array as its element's array", () => {
    expect(
      encodingType(column("q", "public.posint", { type_kind: "domain", base_type: "integer" }))
    ).toBe("integer");
    expect(
      encodingType(
        column("a", "bigint[]", { is_array: true, element_type: "bigint", base_type: "bigint" })
      )
    ).toBe("bigint[]");
    expect(encodingType(column("t", "text"))).toBe("text");
  });
});

describe("writable", () => {
  it("refuses what the database computes, and a key on an existing row", () => {
    const generated = column("g", "text", { generated: "stored", is_updatable: false });
    const always = column("i", "bigint", { identity: "always", is_updatable: false });
    const pk = column("id", "bigint", { is_primary_key: true });
    for (const mode of ["new", "existing"] as const) {
      expect(writable(generated, mode)).toBe(false);
      expect(writable(always, mode)).toBe(false);
    }
    expect(writable(pk, "new")).toBe(true);
    expect(writable(pk, "existing")).toBe(false);
    expect(isComputed(generated)).toBe(true);
    expect(isComputed(pk)).toBe(false);
  });

  it("writes a column missing is_updatable, and identity by_default", () => {
    const { is_updatable: _dropped, ...bare } = column("x", "text");
    void _dropped;
    expect(writable(bare as Parameters<typeof writable>[0], "existing")).toBe(true);
    expect(writable(column("id", "bigint", { identity: "by_default" }), "new")).toBe(true);
  });
});
