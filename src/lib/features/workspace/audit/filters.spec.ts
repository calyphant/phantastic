import { describe, expect, it } from "vitest";
import { filtersOf, searchOf } from "./filters.ts";

describe("audit filters in the URL", () => {
  it("reads only set filters and writes them back in a fixed order", () => {
    const filters = filtersOf(
      new URLSearchParams("since=2026-11-01T00:00:00.000Z&action=connection.create&actor_id=")
    );
    expect(filters).toEqual({ action: "connection.create", since: "2026-11-01T00:00:00.000Z" });
    expect(searchOf(filters)).toBe("?action=connection.create&since=2026-11-01T00%3A00%3A00.000Z");
  });

  it("writes nothing for no filters", () => {
    expect(searchOf({})).toBe("");
  });
});
