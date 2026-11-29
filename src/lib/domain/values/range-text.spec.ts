import { describe, expect, it } from "vitest";
import { formatMultirange, formatRange, parseMultirange, parseRange } from "./range-text";

describe("range text", () => {
  it.each([
    [
      "[1,5)",
      { empty: false, lower: "1", upper: "5", lowerInclusive: true, upperInclusive: false },
    ],
    [
      "(,10]",
      { empty: false, lower: null, upper: "10", lowerInclusive: false, upperInclusive: true },
    ],
    [
      "empty",
      { empty: true, lower: null, upper: null, lowerInclusive: true, upperInclusive: false },
    ],
    [
      '["2026-01-01 00:00:00+00","2026-01-02 00:00:00+00")',
      {
        empty: false,
        lower: "2026-01-01 00:00:00+00",
        upper: "2026-01-02 00:00:00+00",
        lowerInclusive: true,
        upperInclusive: false,
      },
    ],
  ])("parses %s", (text, parts) => {
    expect(parseRange(text)).toEqual(parts);
  });

  it("formats back, quoting a bound with a space and leaving an unbounded end open", () => {
    expect(
      formatRange({
        empty: false,
        lower: "2026-01-01 00:00:00+00",
        upper: null,
        lowerInclusive: true,
        upperInclusive: true,
      })
    ).toBe('["2026-01-01 00:00:00+00",)');
    expect(
      formatRange({
        empty: false,
        lower: "1",
        upper: "5",
        lowerInclusive: false,
        upperInclusive: true,
      })
    ).toBe("(1,5]");
    expect(parseRange("1 to 5")).toBeNull();
  });

  it("splits and joins a multirange", () => {
    expect(parseMultirange("{[1,3),[5,9)}")).toEqual(["[1,3)", "[5,9)"]);
    expect(parseMultirange("{}")).toEqual([]);
    expect(formatMultirange(["[1,3)", "[5,9)"])).toBe("{[1,3),[5,9)}");
    expect(parseMultirange("[1,3)")).toBeNull();
  });
});
