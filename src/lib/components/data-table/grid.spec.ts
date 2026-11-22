import { describe, expect, it } from "vitest";
import { moveCell, uniqueByKey } from "./grid.ts";

describe("uniqueByKey", () => {
  it("keeps the first of rows that share a key, in order", () => {
    const rows = [
      { id: "a", v: 1 },
      { id: "b", v: 2 },
      { id: "a", v: 3 },
    ];
    expect(uniqueByKey(rows, (r) => r.id)).toEqual([
      { id: "a", v: 1 },
      { id: "b", v: 2 },
    ]);
  });
});

describe("moveCell", () => {
  const bounds = { rows: 50, cols: 4, page: 10 };
  const at = { row: 5, col: 2 };

  it.each([
    ["ArrowDown", false, { row: 6, col: 2 }],
    ["ArrowUp", false, { row: 4, col: 2 }],
    ["ArrowRight", false, { row: 5, col: 3 }],
    ["ArrowLeft", false, { row: 5, col: 1 }],
    ["Home", false, { row: 5, col: 0 }],
    ["End", false, { row: 5, col: 3 }],
    ["Home", true, { row: 0, col: 0 }],
    ["End", true, { row: 50, col: 3 }],
    ["PageDown", false, { row: 15, col: 2 }],
    ["PageUp", false, { row: 0, col: 2 }],
  ] as const)("%s (ctrl %s) moves to %o", (key, ctrl, to) => {
    expect(moveCell(key, at, bounds, ctrl)).toEqual(to);
  });

  it("stops at the edges", () => {
    expect(moveCell("ArrowUp", { row: 0, col: 0 }, bounds, false)).toEqual({ row: 0, col: 0 });
    expect(moveCell("ArrowLeft", { row: 0, col: 0 }, bounds, false)).toEqual({ row: 0, col: 0 });
    expect(moveCell("ArrowDown", { row: 50, col: 3 }, bounds, false)).toEqual({ row: 50, col: 3 });
    expect(moveCell("PageDown", { row: 45, col: 3 }, bounds, false)).toEqual({ row: 50, col: 3 });
  });

  it("ignores other keys", () => {
    expect(moveCell("a", at, bounds, false)).toBeNull();
  });
});
