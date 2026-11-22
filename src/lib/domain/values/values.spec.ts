import { describe, expect, it } from "vitest";
import { decodeValue, MASK_PLACEHOLDER, UNREADABLE } from "./decode";
import { DEFAULT, encodeValue, MASKED, type CellInput, type JsonValue } from "./encode";
import { pgKind } from "./pg-type";

function wire(pgType: string, input: CellInput): JsonValue {
  const encoded = encodeValue(pgType, input);
  if (!encoded.ok) throw new Error(`${pgType} refused ${JSON.stringify(input)}: ${encoded.reason}`);
  return encoded.wire;
}

/** decode(encode(x)): what the editor shows after its own value is written and read back. */
const roundTrip = (pgType: string, input: CellInput) => decodeValue(pgType, wire(pgType, input));

describe("pgKind", () => {
  it.each([
    ["int8", { array: false, kind: "bigint" }],
    ["numeric(10,2)", { array: false, kind: "numeric" }],
    ["timestamp(3) with time zone", { array: false, kind: "timestamptz" }],
    ["timestamp without time zone", { array: false, kind: "timestamp" }],
    ["jsonb", { array: false, kind: "json" }],
    ["uuid", { array: false, kind: "text" }],
    ["_int4", { array: true, element: { array: false, kind: "integer" } }],
    ["bigint[]", { array: true, element: { array: false, kind: "bigint" } }],
  ])("%s", (type, kind) => {
    expect(pgKind(type)).toEqual(kind);
  });
});

describe("round trip: decode(encode(x)) === x", () => {
  it.each([
    ["integer", "-2147483648"],
    ["smallint", "32767"],
    ["bigint", "9007199254740993"],
    ["bigint", "-9223372036854775808"],
    ["numeric", "123456789012345678901234567890.123456789"],
    ["numeric", "1234.50"],
    ["numeric", "NaN"],
    ["double precision", "1.5"],
    ["real", "-Infinity"],
    ["timestamptz", "2026-03-04T03:06:07.123456+00:00"],
    ["timestamptz", "2026-03-04T03:06:07+00:00"],
    ["timestamp", "2026-03-04T05:06:07"],
    ["date", "0050-02-28"],
    ["interval", "P1M2DT3H4M5S"],
    ["interval", "-P1D"],
    ["interval", "P-1DT-2H-0.5S"],
    ["bytea", "3q2+7w=="],
    ["bytea", ""],
    ["text", "••••••"],
    ["uuid", "0b3e0c0e-5c55-4a52-9d2f-6a1d0f0e8a11"],
  ])("%s %j", (type, input) => {
    expect(roundTrip(type, input)).toBe(input);
  });

  it("keeps booleans, NULL and DEFAULT apart", () => {
    expect(roundTrip("boolean", false)).toBe(false);
    expect(roundTrip("integer", null)).toBeNull();
    expect(roundTrip("integer", DEFAULT)).toBe(DEFAULT);
    expect(wire("integer", null)).toBeNull();
    expect(wire("integer", DEFAULT)).toEqual({ $default: true });
  });

  it("round trips nested arrays with NULL elements", () => {
    const input = [
      ["1", null],
      ["9007199254740993", "-2"],
    ];
    expect(wire("bigint[][]", input)).toEqual([
      ["1", null],
      ["9007199254740993", "-2"],
    ]);
    expect(roundTrip("bigint[][]", input)).toEqual(input);
    expect(roundTrip("_text", [])).toEqual([]);
  });

  it("round trips json through the API, which parses the text it is sent", () => {
    for (const text of ['{"a":1}', "[1,true,null]", '"hello"', "3", '{"$default":true}']) {
      const sent = wire("jsonb", text);
      expect(sent).toBe(text);
      // The read form is the parsed document, not the text.
      expect(decodeValue("jsonb", JSON.parse(sent as string))).toBe(text);
    }
  });
});

describe("encodeValue", () => {
  it("normalises timestamptz to UTC and keeps microseconds as digits", () => {
    expect(wire("timestamptz", "2026-03-04T05:06:07.5+02:00")).toBe(
      "2026-03-04T03:06:07.500000+00:00"
    );
    expect(wire("timestamptz", "2026-03-04 03:06:07")).toBe("2026-03-04T03:06:07+00:00");
    // A timestamp column ignores the offset, as PostgreSQL does.
    expect(wire("timestamp", "2026-03-04T05:06:07+02:00")).toBe("2026-03-04T05:06:07");
  });

  it("moves a leap second to the next minute, which is what PostgreSQL stores", () => {
    expect(wire("timestamptz", "2016-12-31T23:59:60Z")).toBe("2017-01-01T00:00:00+00:00");
  });

  it("turns PostgreSQL's hex bytea into base64", () => {
    expect(wire("bytea", "\\xdeadbeef")).toBe("3q2+7w==");
    expect(wire("bytea", "\\x")).toBe("");
  });

  it.each([
    ["integer", "1.9", "not_an_integer"],
    ["integer", "2147483648", "out_of_range"],
    ["bigint", "9223372036854775808", "out_of_range"],
    ["numeric", "1e5", "not_a_number"],
    ["double precision", "", "not_a_number"],
    ["boolean", "true", "not_a_boolean"],
    ["timestamptz", "2026-02-30T00:00:00Z", "not_a_timestamp"],
    ["timestamptz", "yesterday", "not_a_timestamp"],
    ["date", "2026-02-29", "not_a_date"],
    ["interval", "1 day", "not_a_duration"],
    ["interval", "P", "not_a_duration"],
    ["bytea", "not base64!", "not_base64"],
    ["bytea", "\\xabc", "not_base64"],
    ["json", "{a:1}", "not_json"],
    ["integer[]", "1", "not_an_array"],
    ["integer", ["1"], "not_text"],
  ] as const)("refuses %s %j as %s, without throwing", (type, input, reason) => {
    expect(encodeValue(type, input as CellInput)).toEqual({ ok: false, reason });
  });

  it("allows DEFAULT for a whole cell only", () => {
    expect(encodeValue("integer[]", [DEFAULT])).toEqual({ ok: false, reason: "not_text" });
  });

  it("never writes a masked cell", () => {
    expect(encodeValue("text", MASKED)).toEqual({ ok: false, reason: "masked" });
  });
});

describe("decodeValue", () => {
  it("masks every value of a sensitive column and the placeholder in a typed column", () => {
    expect(decodeValue("text", "Ada", { sensitive: true })).toBe(MASKED);
    expect(decodeValue("bigint", MASK_PLACEHOLDER)).toBe(MASKED);
    expect(decodeValue("timestamptz", MASK_PLACEHOLDER)).toBe(MASKED);
  });

  it("reads the older numeric forms the API used to send", () => {
    expect(decodeValue("bigint", 42)).toBe("42");
    expect(decodeValue("numeric", 1.25)).toBe("1.25");
    expect(decodeValue("interval", 90)).toBe("PT90S");
  });

  it("reports a value that does not fit its type as unreadable instead of guessing", () => {
    expect(decodeValue("bigint", 2 ** 60)).toBe(UNREADABLE);
    expect(decodeValue("boolean", "true")).toBe(UNREADABLE);
    expect(decodeValue("integer[]", "{1,2}")).toBe(UNREADABLE);
    expect(decodeValue("timestamptz", { at: 1 })).toBe(UNREADABLE);
  });

  it("reads a json document shaped like the DEFAULT sentinel as a document", () => {
    expect(decodeValue("jsonb", { $default: true })).toBe('{"$default":true}');
  });
});
