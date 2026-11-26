import { describe, expect, it } from "vitest";
import { workspace } from "#lib/api/index.ts";
import { tablesKeys } from "./keys";

const scope = workspace("11111111-1111-4111-8111-111111111111");

describe("tablesKeys", () => {
  it("gives two equal filter sets in a different key order one key", () => {
    const a = tablesKeys.rows(
      scope,
      "c",
      "public",
      "users",
      {
        filters: [{ column: "age", operator: "gt", value: 5 }],
        sort: [{ column: "id", direction: "asc" }],
      },
      0
    );
    const b = tablesKeys.rows(
      scope,
      "c",
      "public",
      "users",
      {
        sort: [{ direction: "asc", column: "id" }],
        filters: [{ value: 5, operator: "gt", column: "age" }],
      },
      0
    );
    expect(a).toEqual(b);
  });

  it("keeps filter order, since it is part of the query", () => {
    const one = { column: "a", operator: "is_null" as const };
    const two = { column: "b", operator: "is_null" as const };
    expect(tablesKeys.rows(scope, "c", "s", "t", { filters: [one, two] }, 0)).not.toEqual(
      tablesKeys.rows(scope, "c", "s", "t", { filters: [two, one] }, 0)
    );
  });

  it("puts every page of a table under its rows prefix", () => {
    const prefix = tablesKeys.rowsOf(scope, "c", "public", "users");
    const page = tablesKeys.rows(scope, "c", "public", "users", {}, 3);
    expect(page.slice(0, prefix.length)).toEqual(prefix);
    expect(prefix.slice(1, 3)).toEqual(["tables", "rows"]);
  });
});
