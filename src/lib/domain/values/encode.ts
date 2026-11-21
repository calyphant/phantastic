import { pgKind, type PgKind, type ScalarKind } from "./pg-type";

// Turns what a person entered in a cell into the JSON the row routes accept (tables.md, "Value
// encoding"). It never throws: input it cannot encode comes back as a reason the editor shows,
// and nothing is sent.

/** Write SQL `DEFAULT` for the column. Sent as exactly `{"$default": true}`. */
export const DEFAULT: Readonly<{ $default: true }> = Object.freeze({ $default: true });

/** A masked cell, as decoded from a sensitive column. It holds no value and cannot be written. */
export const MASKED: Readonly<{ masked: true }> = Object.freeze({ masked: true });

/**
 * A cell as the editor holds it: text for most types (the person types it), a boolean for
 * `boolean`, `null` for SQL NULL, `DEFAULT`, or an array of these for an array column.
 */
export type CellInput = string | boolean | null | typeof DEFAULT | readonly CellInput[];

export type JsonValue =
  string | number | boolean | null | JsonValue[] | { [key: string]: JsonValue };

type EncodeFailure =
  | "masked"
  | "not_an_integer"
  | "out_of_range"
  | "not_a_number"
  | "not_a_boolean"
  | "not_a_timestamp"
  | "not_a_date"
  | "not_a_duration"
  | "not_base64"
  | "not_json"
  | "not_an_array"
  | "not_text";

export type Encoded = { ok: true; wire: JsonValue } | { ok: false; reason: EncodeFailure };

const ok = (wire: JsonValue): Encoded => ({ ok: true, wire });
const fail = (reason: EncodeFailure): Encoded => ({ ok: false, reason });

const RANGES: Partial<Record<ScalarKind, [bigint, bigint]>> = {
  smallint: [-32768n, 32767n],
  integer: [-2147483648n, 2147483647n],
  bigint: [-9223372036854775808n, 9223372036854775807n],
};

function encodeInteger(text: string, kind: ScalarKind): Encoded {
  const trimmed = text.trim();
  if (!/^-?\d+$/.test(trimmed)) return fail("not_an_integer");
  const [min, max] = RANGES[kind]!;
  const value = BigInt(trimmed);
  if (value < min || value > max) return fail("out_of_range");
  // `bigint` travels as a string so values past 2^53 stay exact; the smaller ones fit a number.
  return kind === "bigint" ? ok(value.toString()) : ok(Number(value));
}

const NUMERIC = /^-?(?:\d+\.?\d*|\.\d+)$/;
const SPECIAL = new Set(["NaN", "Infinity", "-Infinity"]);

function encodeNumeric(text: string): Encoded {
  const trimmed = text.trim();
  if (SPECIAL.has(trimmed)) return ok(trimmed);
  // Exponent form is refused: the API writes numeric without it, and the editor shows what is stored.
  if (!NUMERIC.test(trimmed)) return fail("not_a_number");
  return ok(trimmed);
}

function encodeFloat(text: string): Encoded {
  const trimmed = text.trim();
  if (SPECIAL.has(trimmed)) return ok(trimmed);
  const value = Number(trimmed);
  return trimmed !== "" && Number.isFinite(value) ? ok(value) : fail("not_a_number");
}

const TIMESTAMP =
  /^(\d{4})-(\d{2})-(\d{2})[T ](\d{2}):(\d{2}):(\d{2})(?:\.(\d{1,6}))?(Z|[+-]\d{2}(?::?\d{2})?)?$/i;

const pad = (n: number, width = 2) => String(n).padStart(width, "0");

/** A UTC instant from parts. `Date.UTC` reads years below 100 as 19xx; `setUTCFullYear` does not. */
function utc(year: number, month: number, day: number, hour = 0, minute = 0, second = 0): Date {
  const date = new Date(0);
  date.setUTCFullYear(year, month - 1, day);
  date.setUTCHours(hour, minute, second, 0);
  return date;
}

/**
 * An ISO timestamp in UTC, in the API's own form (`2026-03-04T03:06:07.123000+00:00`, without
 * the fraction when it is zero). Microseconds are kept as digits, not rounded through a `Date`.
 * A leap second (`23:59:60`) becomes the next minute, which is what PostgreSQL stores.
 */
function encodeTimestamp(text: string, withZone: boolean): Encoded {
  const match = TIMESTAMP.exec(text.trim());
  if (!match) return fail("not_a_timestamp");
  const [, y, mo, d, h, mi, s, fraction = "", zone = ""] = match;
  const [year, month, day, hour, minute, second] = [y, mo, d, h, mi, s].map(Number);
  if (month < 1 || month > 12 || day < 1 || day > 31 || hour > 23 || minute > 59 || second > 60) {
    return fail("not_a_timestamp");
  }
  if (utc(year, month, day).getUTCDate() !== day) return fail("not_a_timestamp");
  let offsetMinutes = 0;
  // A `timestamp` column ignores an offset (PostgreSQL's rule); `timestamptz` honours it, and
  // takes a value without one as UTC.
  if (withZone && zone && zone.toUpperCase() !== "Z") {
    const sign = zone.startsWith("-") ? -1 : 1;
    const digits = zone.slice(1).replace(":", "");
    offsetMinutes = sign * (Number(digits.slice(0, 2)) * 60 + Number(digits.slice(2) || 0));
  }
  const at = utc(year, month, day, hour, minute - offsetMinutes, second);
  const micros = fraction.padEnd(6, "0");
  const date = `${pad(at.getUTCFullYear(), 4)}-${pad(at.getUTCMonth() + 1)}-${pad(at.getUTCDate())}`;
  const time = `${pad(at.getUTCHours())}:${pad(at.getUTCMinutes())}:${pad(at.getUTCSeconds())}`;
  const tail = /^0+$/.test(micros) ? "" : `.${micros}`;
  return ok(`${date}T${time}${tail}${withZone ? "+00:00" : ""}`);
}

function encodeDate(text: string): Encoded {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(text.trim());
  if (!match) return fail("not_a_date");
  const [year, month, day] = match.slice(1).map(Number);
  const check = utc(year, month, day);
  return check.getUTCMonth() === month - 1 && check.getUTCDate() === day
    ? ok(text.trim())
    : fail("not_a_date");
}

// ISO 8601 durations as PostgreSQL writes them, including negative parts (`P-1DT-2H`) and a
// negative whole (`-P1D`). Months stay months: they are not days.
const DURATION =
  /^-?P(?!$)(?:-?\d+Y)?(?:-?\d+M)?(?:-?\d+W)?(?:-?\d+D)?(?:T(?!$)(?:-?\d+H)?(?:-?\d+M)?(?:-?\d+(?:\.\d+)?S)?)?$/;

function encodeInterval(text: string): Encoded {
  const trimmed = text.trim().toUpperCase();
  return DURATION.test(trimmed) ? ok(trimmed) : fail("not_a_duration");
}

const BASE64 = /^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/;

/** Base64, or PostgreSQL's hex form (`\xdeadbeef`) turned into base64. */
function encodeBytea(text: string): Encoded {
  const trimmed = text.trim();
  if (/^\\x/i.test(trimmed)) {
    const hex = trimmed.slice(2);
    if (!/^(?:[0-9a-f]{2})*$/i.test(hex)) return fail("not_base64");
    const bytes = hex.match(/../g)?.map((pair) => String.fromCharCode(parseInt(pair, 16))) ?? [];
    return ok(btoa(bytes.join("")));
  }
  return BASE64.test(trimmed) ? ok(trimmed) : fail("not_base64");
}

/**
 * JSON is sent as its text, which the API parses: that is the only form in which a document that
 * is a string, or a literal `{"$default": true}`, survives the trip.
 */
function encodeJson(text: string): Encoded {
  try {
    JSON.parse(text);
  } catch {
    return fail("not_json");
  }
  return ok(text);
}

function encodeScalar(kind: ScalarKind, input: string | boolean): Encoded {
  if (kind === "boolean") return typeof input === "boolean" ? ok(input) : fail("not_a_boolean");
  if (typeof input !== "string") return fail("not_text");
  switch (kind) {
    case "smallint":
    case "integer":
    case "bigint":
      return encodeInteger(input, kind);
    case "numeric":
      return encodeNumeric(input);
    case "float":
      return encodeFloat(input);
    case "timestamptz":
      return encodeTimestamp(input, true);
    case "timestamp":
      return encodeTimestamp(input, false);
    case "date":
      return encodeDate(input);
    case "interval":
      return encodeInterval(input);
    case "bytea":
      return encodeBytea(input);
    case "json":
      return encodeJson(input);
    case "text":
      return ok(input);
  }
}

const isDefault = (input: unknown): input is typeof DEFAULT => input === DEFAULT;
const isMasked = (input: unknown): boolean =>
  typeof input === "object" && input !== null && "masked" in input;

function encodeAs(kind: PgKind, input: CellInput, top: boolean): Encoded {
  if (input === null) return ok(null);
  if (isMasked(input)) return fail("masked");
  if (isDefault(input)) return top ? ok({ $default: true }) : fail("not_text");
  if (kind.array) {
    if (!Array.isArray(input)) return fail("not_an_array");
    const wire: JsonValue[] = [];
    for (const element of input as readonly CellInput[]) {
      const encoded = encodeAs(kind.element, element, false);
      if (!encoded.ok) return encoded;
      wire.push(encoded.wire);
    }
    return ok(wire);
  }
  if (Array.isArray(input)) return fail("not_text");
  return encodeScalar(kind.kind, input as string | boolean);
}

/**
 * The wire value for `input` in a column of `pgType`. `DEFAULT` is only valid for the whole cell,
 * never inside an array, and a masked cell can never be written (`MASKED_VALUE_WRITE`).
 */
export function encodeValue(pgType: string, input: CellInput | typeof MASKED): Encoded {
  return encodeAs(pgKind(pgType), input as CellInput, true);
}
