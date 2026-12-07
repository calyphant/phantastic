import { describe, expect, it } from "vitest";
import { chooseSchema } from "./schema-choice";

describe("chooseSchema (D2)", () => {
  const listed = ["public", "sales", "Weird-Schema"];

  it("takes the requested schema when it is listed", () => {
    expect(chooseSchema("sales", listed, null)).toBe("sales");
  });

  it("replaces a requested schema that is not listed, or that the routes refuse", () => {
    expect(chooseSchema("gone", listed, "sales")).toBe("sales");
    expect(chooseSchema("Weird-Schema", listed, null)).toBe("public");
  });

  it("falls back to the workspace default, where null means public", () => {
    expect(chooseSchema(null, listed, "sales")).toBe("sales");
    expect(chooseSchema(null, listed, null)).toBe("public");
  });

  it("falls back to public when the default is not listed, then the first listed", () => {
    expect(chooseSchema(null, listed, "archive")).toBe("public");
    expect(chooseSchema(null, ["sales", "audit"], "archive")).toBe("sales");
  });

  it("chooses nothing when no listed schema can be opened", () => {
    expect(chooseSchema(null, ["Weird-Schema"], null)).toBeNull();
    expect(chooseSchema("x", [], null)).toBeNull();
  });

  it("chooses any listed name when identifiers are not required (Phase 5 D2)", () => {
    const opts = { requireIdentifier: false };
    expect(chooseSchema("Weird-Schema", ["public", "Weird-Schema"], null, opts)).toBe(
      "Weird-Schema"
    );
    expect(chooseSchema(null, ["Weird-Schema"], null, opts)).toBe("Weird-Schema");
  });
});
