import { describe, expect, it } from "vitest";
import { checkField } from "./check";
import { DEFAULT } from "./encode";
import type { EditorSpec } from "./editor-kind";

const numeric52: EditorSpec = {
  editor: { kind: "numeric", precision: 5, scale: 2 },
  pgType: "numeric(5,2)",
};
const reason = (spec: EditorSpec, input: Parameters<typeof checkField>[1]) => {
  const result = checkField(spec, input);
  return result.ok ? null : result.reason;
};

describe("checkField", () => {
  it("holds numeric(5,2) to three whole digits and two decimals", () => {
    expect(reason(numeric52, "999.99")).toBeNull();
    expect(reason(numeric52, "-12.5")).toBeNull();
    expect(reason(numeric52, "1000")).toBe("too_many_digits");
    expect(reason(numeric52, "1.234")).toBe("too_many_decimals");
    expect(reason(numeric52, "1e3")).toBe("not_a_number");
    expect(reason(numeric52, "NaN")).toBeNull();
  });

  it("keeps a 19-digit bigint exact and refuses one past the 64-bit range", () => {
    const bigint: EditorSpec = { editor: { kind: "integer", type: "bigint" }, pgType: "bigint" };
    expect(checkField(bigint, "9223372036854775807")).toEqual({
      ok: true,
      wire: "9223372036854775807",
    });
    expect(reason(bigint, "9223372036854775808")).toBe("out_of_range");
  });

  it("holds the integer bounds", () => {
    const smallint: EditorSpec = {
      editor: { kind: "integer", type: "smallint" },
      pgType: "smallint",
    };
    expect(reason(smallint, "32767")).toBeNull();
    expect(reason(smallint, "32768")).toBe("out_of_range");
    expect(reason(smallint, "-32769")).toBe("out_of_range");
  });

  it("counts text length in characters", () => {
    const short: EditorSpec = {
      editor: { kind: "text", maxLength: 3 },
      pgType: "character varying(3)",
    };
    expect(reason(short, "😀😀😀")).toBeNull();
    expect(reason(short, "abcd")).toBe("too_long");
  });

  it("refuses a fraction past datetime_precision, and any at precision 0", () => {
    const ts0: EditorSpec = {
      editor: { kind: "timestamp", zone: false, precision: 0 },
      pgType: "timestamp(0) without time zone",
    };
    expect(reason(ts0, "2026-03-04T05:06:07")).toBeNull();
    expect(reason(ts0, "2026-03-04T05:06:07.5")).toBe("too_precise");
    const ts3: EditorSpec = {
      editor: { kind: "timestamp", zone: false, precision: 3 },
      pgType: "timestamp(3) without time zone",
    };
    expect(reason(ts3, "2026-03-04T05:06:07.123")).toBeNull();
    expect(reason(ts3, "2026-03-04T05:06:07.1234")).toBe("too_precise");
  });

  it("takes only a listed enum value, unless the list is unknown", () => {
    const status: EditorSpec = {
      editor: { kind: "enum", name: "s", values: ["a", "b"] },
      pgType: "s",
    };
    expect(reason(status, "a")).toBeNull();
    expect(reason(status, "z")).toBe("not_listed");
    expect(
      reason({ ...status, editor: { kind: "enum", name: "s", values: null } }, "z")
    ).toBeNull();
  });

  it("checks each array item with the element's limits, NULL items allowed", () => {
    const prices: EditorSpec = {
      editor: { kind: "array", element: numeric52 },
      pgType: "numeric(5,2)[]",
    };
    expect(checkField(prices, ["1.00", null])).toEqual({ ok: true, wire: ["1.00", null] });
    expect(reason(prices, ["1.00", "1000"])).toBe("too_many_digits");
    expect(reason(prices, [["1.234"]])).toBe("too_many_decimals");
  });

  it("passes NULL and DEFAULT through", () => {
    expect(checkField(numeric52, null)).toEqual({ ok: true, wire: null });
    expect(checkField(numeric52, DEFAULT)).toEqual({ ok: true, wire: { $default: true } });
  });
});
