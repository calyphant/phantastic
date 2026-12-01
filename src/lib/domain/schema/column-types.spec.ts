import { describe, expect, it } from "vitest";
import { COLUMN_TYPES, typeByName, typeShape, typeSql } from "./column-types.ts";

// Phase 5 task 11 (D15): the catalogue as schema-editor.md lists it, and the type text a form sends.

describe("COLUMN_TYPES", () => {
  it("holds the 60 types the doc lists, each once", () => {
    expect(COLUMN_TYPES).toHaveLength(60);
    expect(new Set(COLUMN_TYPES.map((t) => t.name)).size).toBe(60);
  });

  it("names the extension each type needs, and no other", () => {
    const needing = Object.fromEntries(
      COLUMN_TYPES.filter((t) => t.requires_extension).map((t) => [t.name, t.requires_extension])
    );
    expect(needing).toEqual({
      citext: "citext",
      vector: "vector",
      geometry: "postgis",
      geography: "postgis",
      hstore: "hstore",
      ltree: "ltree",
    });
  });

  it("carries vector's presets and bounds", () => {
    const vector = typeByName("vector");
    expect(vector?.vector_dimension_presets?.openai_small).toBe(1536);
    expect(vector?.vector_dimensions_max).toBe(16000);
  });
});

describe("typeSql", () => {
  it.each([
    ["varchar", { length: 255 }, "varchar(255)"],
    ["numeric", { precision: 10, scale: 2 }, "numeric(10,2)"],
    ["vector", { dimensions: 1536 }, "vector(1536)"],
    ["text", { array: true }, "text[]"],
    ["double_precision", {}, "double precision"],
    ["integer", {}, "integer"],
  ] as const)("%s with %o is %s", (name, options, sql) => {
    expect(typeSql({ name }, options)).toBe(sql);
  });

  it("says which options a type takes", () => {
    expect(typeShape("varchar")).toBe("length");
    expect(typeShape("numeric")).toBe("precision");
    expect(typeShape("vector")).toBe("dimensions");
    expect(typeShape("jsonb")).toBe("plain");
  });
});
