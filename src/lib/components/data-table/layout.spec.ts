import { describe, expect, it } from "vitest";
import { columnWidth, gridTemplate, gutterWidths, stickyOffsets } from "./layout.ts";

const col = (id: string, extra = {}) => ({ id, header: id, ...extra });

describe("table layout", () => {
  it("keeps a resized width above the column's minimum", () => {
    expect(columnWidth(col("a", { width: 120 }), {})).toBe(120);
    expect(columnWidth(col("a", { width: 120 }), { a: 200 })).toBe(200);
    expect(columnWidth(col("a", { minWidth: 80 }), { a: 10 })).toBe(80);
  });

  it("freezes the gutters and only a leading run of frozen columns", () => {
    const columns = [
      col("a", { frozen: true }),
      col("b", { frozen: true }),
      col("c"),
      col("d", { frozen: true }),
    ];
    const offsets = stickyOffsets(gutterWidths(true, true), columns, [100, 50, 70, 90]);
    expect(offsets).toEqual([0, 48, 84, 184, null, null]);
  });

  it("ends the template with a filler track", () => {
    expect(gridTemplate([48], [100, 60])).toBe("48px 100px 60px minmax(0, 1fr)");
  });
});
