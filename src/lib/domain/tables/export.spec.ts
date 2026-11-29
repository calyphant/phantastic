import { describe, expect, it } from "vitest";
import { exportWindows, FALLBACK_EXPORT_ROWS } from "./export.ts";

// Phase 4 D22: the windows of an export.

describe("exportWindows", () => {
  it("exports a table that fits the cap as one whole file", () => {
    expect(exportWindows(1500, 10_000)).toEqual({
      windows: [{ offset: 0, limit: 10_000, from: 1, to: 1500 }],
      whole: true,
      partial: false,
    });
  });

  it("splits a larger table into windows at multiples of the cap", () => {
    expect(exportWindows(25_000, 10_000).windows).toEqual([
      { offset: 0, limit: 10_000, from: 1, to: 10_000 },
      { offset: 10_000, limit: 10_000, from: 10_001, to: 20_000 },
      { offset: 20_000, limit: 10_000, from: 20_001, to: 25_000 },
    ]);
  });

  it("offers only the first window when the total or the cap is unknown", () => {
    expect(exportWindows(null, 5000)).toEqual({
      windows: [{ offset: 0, limit: 5000, from: 1, to: 5000 }],
      whole: false,
      partial: true,
    });
    expect(exportWindows(80, null).windows[0].limit).toBe(FALLBACK_EXPORT_ROWS);
    expect(exportWindows(80, null).partial).toBe(true);
  });
});
