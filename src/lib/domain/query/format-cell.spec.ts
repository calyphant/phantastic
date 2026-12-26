import { describe, expect, it } from "vitest";
import { MASK_PLACEHOLDER } from "#lib/domain/values/decode.ts";
import { adhocCellCopyText, formatAdhocCell } from "./format-cell.ts";

const ctx = { locale: "en-US", zone: "UTC" };

describe("formatAdhocCell", () => {
  it("preserves bigint and numeric strings verbatim, right-aligned in monospace", () => {
    const big = formatAdhocCell("9007199254740993123456", "numeric", ctx);
    expect(big).toMatchObject({
      kind: "text",
      text: "9007199254740993123456",
      align: "end",
      mono: true,
    });
    expect(adhocCellCopyText(big)).toBe("9007199254740993123456");

    const dec = formatAdhocCell("12345.6700", null, ctx);
    expect(dec).toMatchObject({ kind: "text", text: "12345.6700", align: "end", mono: true });
  });

  it("handles special floats, booleans, objects/arrays, null, undefined, and masks", () => {
    expect(formatAdhocCell(null, null, ctx)).toEqual({ kind: "null" });
    expect(formatAdhocCell(undefined, null, ctx)).toEqual({ kind: "unknown" });
    expect(formatAdhocCell(MASK_PLACEHOLDER, "categorical", ctx)).toEqual({ kind: "masked" });
    expect(adhocCellCopyText({ kind: "masked" })).toBe(MASK_PLACEHOLDER);
    expect(formatAdhocCell("NaN", "numeric", ctx)).toMatchObject({
      kind: "text",
      text: "NaN",
      align: "end",
    });
    expect(formatAdhocCell(Infinity, "numeric", ctx)).toMatchObject({
      kind: "text",
      text: "∞",
      align: "end",
    });
    expect(formatAdhocCell(-Infinity, "numeric", ctx)).toMatchObject({
      kind: "text",
      text: "−∞",
      align: "end",
    });
    expect(formatAdhocCell(true, null, ctx)).toMatchObject({
      kind: "text",
      text: "true",
      mono: true,
    });
    expect(formatAdhocCell({ a: 1 }, null, ctx)).toMatchObject({
      kind: "text",
      text: '{"a":1}',
      mono: true,
    });
    expect(formatAdhocCell([1, 2], null, ctx)).toMatchObject({
      kind: "text",
      text: "[1,2]",
      mono: true,
    });
  });

  it("exposes datetime for timestamps and truncates long text while keeping full copy value", () => {
    const ts = formatAdhocCell("2026-12-20T10:15:00+00:00", "temporal", ctx);
    expect(ts.kind).toBe("text");
    if (ts.kind === "text") expect(ts.datetime).toBe("2026-12-20T10:15:00+00:00");

    const longStr = "x".repeat(120);
    const cell = formatAdhocCell(longStr, "categorical", ctx);
    expect(cell.kind).toBe("text");
    if (cell.kind === "text") {
      expect(cell.text.length).toBeLessThan(longStr.length);
      expect(cell.full).toBe(longStr);
      expect(adhocCellCopyText(cell)).toBe(longStr);
    }
  });

  it("guards SPECIAL_FLOATS against prototype keys and formats date-only values in UTC", () => {
    const ctor = formatAdhocCell("constructor", "categorical", ctx);
    expect(ctor).toMatchObject({ kind: "text", text: "constructor" });

    const toStr = formatAdhocCell("toString", "categorical", ctx);
    expect(toStr).toMatchObject({ kind: "text", text: "toString" });

    const dateOnly = formatAdhocCell("2026-01-15", "temporal", {
      locale: "en-US",
      zone: "America/Los_Angeles",
    });
    expect(dateOnly.kind).toBe("text");
    if (dateOnly.kind === "text") {
      expect(dateOnly.datetime).toBe("2026-01-15");
      expect(dateOnly.text).toContain("15");
    }
  });
});
