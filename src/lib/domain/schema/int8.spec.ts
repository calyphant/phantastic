import { describe, expect, it } from "vitest";
import { compareInt8, formatInt8, isInt8 } from "./int8.ts";

// Phase 5 task 11 (D25): sequence numbers as exact digit strings.

describe("int8", () => {
  it("accepts both ends of the bigint range and refuses one past each", () => {
    expect(isInt8("9223372036854775807")).toBe(true);
    expect(isInt8("-9223372036854775808")).toBe(true);
    expect(isInt8("9223372036854775808")).toBe(false);
    expect(isInt8("-9223372036854775809")).toBe(false);
  });

  it("refuses anything that is not plain digits", () => {
    for (const text of ["", "1.5", "1e3", " 1", "+1", "abc", "12345678901234567890"]) {
      expect(isInt8(text), text).toBe(false);
    }
  });

  it("compares past the precision of a JS number", () => {
    expect(compareInt8("9223372036854775807", "9223372036854775806")).toBe(1);
    expect(compareInt8("-1", "1")).toBe(-1);
    expect(compareInt8("42", "42")).toBe(0);
  });

  it("formats with digit grouping, exact to the last digit", () => {
    expect(formatInt8("9223372036854775807", "en")).toBe("9,223,372,036,854,775,807");
    expect(formatInt8("-1000", "de")).toBe("-1.000");
  });
});
