import { describe, expect, it } from "vitest";
import {
  inRange,
  isTypingKey,
  moveCell,
  rangeOf,
  rangeStats,
  toTsv,
  tsvField,
  uniqueByKey,
} from "./grid.ts";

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

describe("rangeOf", () => {
  it("orders the corners whichever way the block was dragged", () => {
    expect(rangeOf({ row: 5, col: 4 }, { row: 2, col: 1 })).toEqual({
      top: 2,
      bottom: 5,
      left: 1,
      right: 4,
    });
  });

  it("holds its corners and edges, and nothing outside", () => {
    const range = rangeOf({ row: 2, col: 1 }, { row: 3, col: 2 });
    expect(inRange(range, 2, 1)).toBe(true);
    expect(inRange(range, 3, 2)).toBe(true);
    expect(inRange(range, 4, 2)).toBe(false);
    expect(inRange(range, 2, 0)).toBe(false);
    expect(inRange(null, 2, 1)).toBe(false);
  });
});

describe("toTsv", () => {
  it("joins fields with tabs and lines with line breaks", () => {
    expect(
      toTsv([
        ["1", "ada"],
        ["2", ""],
      ])
    ).toBe("1\tada\n2\t");
  });

  it("quotes a field with a tab, a line break or a quote, doubling its quotes", () => {
    expect(tsvField('say "hi"')).toBe('"say ""hi"""');
    expect(tsvField("a\tb")).toBe('"a\tb"');
    expect(tsvField("a\nb")).toBe('"a\nb"');
    expect(tsvField("plain")).toBe("plain");
  });
});

describe("rangeStats", () => {
  it("counts filled cells and sums the numbers among them", () => {
    expect(rangeStats(["1", "2", "", "ada"])).toEqual({
      count: 3,
      numbers: 2,
      sum: "3",
      average: 1.5,
    });
  });

  it("sums whole numbers past 2^53 exactly", () => {
    expect(rangeStats(["9007199254740993", "1"]).sum).toBe("9007199254740994");
  });

  it("sums fractions as floats", () => {
    expect(rangeStats(["98.50", "12.00"]).sum).toBe("110.5");
  });

  it("has no sum when nothing is a number", () => {
    expect(rangeStats(["ada", ""])).toEqual({ count: 1, numbers: 0, sum: null, average: null });
  });
});

describe("isTypingKey", () => {
  const key = (k: string, mods: Partial<KeyboardEvent> = {}) =>
    isTypingKey({ key: k, ctrlKey: false, metaKey: false, altKey: false, ...mods });

  it("takes one printable character", () => {
    expect(key("a")).toBe(true);
    expect(key("5")).toBe(true);
    expect(key(" ")).toBe(true);
  });

  it("leaves named keys and shortcuts alone", () => {
    expect(key("Enter")).toBe(false);
    expect(key("ArrowDown")).toBe(false);
    expect(key("c", { ctrlKey: true })).toBe(false);
    expect(key("c", { metaKey: true })).toBe(false);
  });
});
