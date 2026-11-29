import { describe, expect, it } from "vitest";
import { column } from "#lib/testing/api/fixtures/tables.ts";
import { CELL_TEXT_LIMIT, computedCell, formatCell, type CellContext } from "./cell-format";

const ctx: CellContext = { sensitive: false, locale: "en-GB", zone: "UTC" };
const show = (type: string, wire: unknown, more: Partial<CellContext> = {}, extra = {}) =>
  formatCell(column("c", type, extra), wire, { ...ctx, ...more });

describe("formatCell", () => {
  it("marks NULL, masked and unreadable values apart from any text", () => {
    expect(show("text", null)).toEqual({ kind: "null" });
    expect(show("text", "111-11-1111", { sensitive: true })).toEqual({ kind: "masked" });
    expect(show("integer", "••••••")).toEqual({ kind: "masked" });
    expect(show("integer", "twelve")).toEqual({ kind: "unknown" });
    expect(show("timestamp with time zone", "yesterday")).toEqual({ kind: "unknown" });
    // A column the row does not carry, as a write's answer can leave one out.
    expect(show("jsonb", undefined)).toEqual({ kind: "unknown" });
  });

  it("shows a bigint past 2^53 exactly, aligned to the end", () => {
    expect(show("bigint", "9007199254740993")).toMatchObject({
      kind: "text",
      text: "9007199254740993",
      align: "end",
    });
    expect(show("numeric", "1234.50")).toMatchObject({ text: "1234.50", align: "end" });
  });

  it("shows NaN and the infinities of a float", () => {
    expect(show("double precision", "NaN")).toMatchObject({ text: "NaN" });
    expect(show("real", "Infinity")).toMatchObject({ text: "∞" });
    expect(show("real", "-Infinity")).toMatchObject({ text: "−∞" });
    expect(show("real", 1.5)).toMatchObject({ text: "1.5", align: "end" });
  });

  it("shows a timestamptz in the viewer's zone and keeps the instant", () => {
    const shown = show("timestamp with time zone", "2026-03-04T03:06:07.123000+00:00", {
      zone: "Pacific/Auckland",
    });
    expect(shown).toMatchObject({
      kind: "text",
      datetime: "2026-03-04T03:06:07.123000+00:00",
    });
    expect(shown.kind === "text" && shown.text).toContain("16:06");
  });

  it("shows a timestamp without a zone as stored", () => {
    expect(show("timestamp without time zone", "2026-03-04T05:06:07")).toMatchObject({
      text: "2026-03-04 05:06:07",
    });
  });

  it("shows bytea as its size", () => {
    expect(show("bytea", "3q2+7w==")).toMatchObject({ text: "4 bytes" });
    expect(show("bytea", "")).toMatchObject({ text: "0 bytes" });
  });

  it("cuts JSON and long text, with the whole value kept", () => {
    const long = "x".repeat(200);
    const shown = show("text", long);
    expect(shown.kind === "text" && shown.text.length).toBe(CELL_TEXT_LIMIT);
    expect(shown.kind === "text" && shown.full).toBe(long);
    const json = show("jsonb", { theme: "dark" });
    expect(json).toMatchObject({ text: '{"theme":"dark"}', full: null, mono: true });
  });

  it("shows booleans and arrays", () => {
    expect(show("boolean", true)).toMatchObject({ text: "true" });
    expect(
      show(
        "bigint[]",
        ["1", null],
        {},
        { is_array: true, element_type: "bigint", base_type: "bigint" }
      )
    ).toMatchObject({
      text: "[1, NULL]",
    });
  });

  it("marks a computed column", () => {
    expect(computedCell(column("g", "text", { generated: "stored", is_updatable: false }))).toBe(
      true
    );
    expect(computedCell(column("t", "text"))).toBe(false);
  });
});
