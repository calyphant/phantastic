import { describe, expect, it } from "vitest";
import { ACCOUNT, scopeKey, workspace } from "#lib/api/index.ts";
import { epochFor, extensionsKeys, schemaKeys } from "./keys.ts";

// Phase 5 task 13: the Schema keys start with their scope, and one schema's reads share a prefix.

const ws = workspace("aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa");

describe("schemaKeys", () => {
  it("starts every key with its scope", () => {
    expect(schemaKeys.tables(ws, "c1", "public")[0]).toBe(scopeKey(ws));
    expect(extensionsKeys.list(ws, "c1")[0]).toBe(scopeKey(ws));
    expect(schemaKeys.indexMethods(ACCOUNT)[0]).toBe(scopeKey(ACCOUNT));
  });

  it("puts one schema's reads under one prefix, and another schema's elsewhere (D31)", () => {
    const prefix = schemaKeys.ofSchema(ws, "c1", "public");
    for (const key of [
      schemaKeys.tables(ws, "c1", "public"),
      schemaKeys.projected(ws, "c1", "public"),
      schemaKeys.constraints(ws, "c1", "public", "users"),
    ]) {
      expect(key.slice(0, prefix.length)).toEqual([...prefix]);
    }
    const sales = schemaKeys.tables(ws, "c1", "sales");
    expect(sales.slice(0, prefix.length)).not.toEqual([...prefix]);
    expect(extensionsKeys.detail(ws, "c1", "postgis")).toContain("postgis");
  });
});

describe("epochFor (D9)", () => {
  it("reads a table page's epoch from the table, and the other pages' from the schema", () => {
    expect(epochFor("table", "public", "users")).toEqual({
      kind: "table",
      schema: "public",
      table: "users",
    });
    for (const page of ["list", "types", "sequences", "compare"] as const) {
      expect(epochFor(page, "sales")).toEqual({ kind: "schema", schema: "sales" });
    }
  });
});
