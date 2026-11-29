import { pgKind, type PgKind, type ScalarKind, type ScalarPgKind } from "./pg-type";
import { checkJson } from "./json-check";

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

export type EncodeFailure =
  | "masked"
  | "not_an_integer"
  | "out_of_range"
  | "not_a_number"
  | "not_a_boolean"
  | "not_a_timestamp"
  | "not_a_date"
  | "not_a_duration"
  | "not_a_time"
  | "not_a_uuid"
  | "not_a_vector"
  | "wrong_dimensions"
  | "not_an_address"
  | "not_a_range"
  | "not_a_multirange"
  | "not_base64"
  | "not_json"
  | "json_lone_surrogate"
  | "jsonb_null_character"
  | "jsonb_number_out_of_range"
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
 * is a string, or a literal `{"$default": true}`, survives the trip. It is checked as PostgreSQL
 * reads it (`checkJson`), so a document the column would refuse is never sent.
 */
function encodeJson(text: string, binary: boolean): Encoded {
  const finding = checkJson(text, binary);
  if (!finding) return ok(text);
  switch (finding.problem) {
    case "lone_surrogate":
      return fail("json_lone_surrogate");
    case "null_character":
      return fail("jsonb_null_character");
    case "number_out_of_range":
      return fail("jsonb_number_out_of_range");
    default:
      return fail("not_json");
  }
}

const TIME = /^(\d{2}):(\d{2})(?::(\d{2})(?:\.(\d{1,6}))?)?$/;
const ZONE = /(Z|[+-]\d{2}(?::?\d{2})?)$/i;

/** `time` and `timetz` as ISO 8601 text; a `timetz` without an offset is taken as UTC. */
function encodeTime(text: string, withZone: boolean): Encoded {
  const trimmed = text.trim();
  const zone = withZone ? (ZONE.exec(trimmed)?.[1] ?? "") : "";
  const clock = zone ? trimmed.slice(0, -zone.length) : trimmed;
  const match = TIME.exec(clock);
  if (!match) return fail("not_a_time");
  const [hour, minute, second = 0] = match.slice(1, 4).map((part) => Number(part ?? 0));
  // 24:00:00 is a valid PostgreSQL time (end of day); anything past it, 24:00:00.5 included, is not.
  const endOfDay = hour === 24 && minute === 0 && second === 0 && !/[1-9]/.test(match[4] ?? "");
  if ((hour > 23 && !endOfDay) || minute > 59 || second > 59) return fail("not_a_time");
  if (withZone && !zone) return ok(`${clock}+00:00`);
  return ok(trimmed);
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** A UUID string, lowercased as PostgreSQL writes it back, so the value read matches the one sent. */
function encodeUuid(text: string): Encoded {
  const trimmed = text.trim();
  return UUID.test(trimmed) ? ok(trimmed.toLowerCase()) : fail("not_a_uuid");
}

/**
 * A pgvector value as a JSON array of finite numbers, from its text form (`[1,2,3]`) or the bare
 * list. The declared dimension is checked here, so a wrong count never reaches the server.
 */
function encodeVector(text: string, dimensions: number | undefined): Encoded {
  const trimmed = text.trim();
  const inner = trimmed.startsWith("[") && trimmed.endsWith("]") ? trimmed.slice(1, -1) : trimmed;
  if (!inner.trim()) return fail("not_a_vector");
  const numbers: number[] = [];
  for (const part of inner.split(",")) {
    const item = part.trim();
    const value = Number(item);
    // `Number("")` is 0 and `Number("NaN")` is NaN: both are refused, as pgvector refuses them.
    if (!item || !Number.isFinite(value)) return fail("not_a_vector");
    numbers.push(value);
  }
  if (dimensions !== undefined && numbers.length !== dimensions) return fail("wrong_dimensions");
  return ok(numbers);
}

const SPARSEVEC =
  /^\{(?:\s*\d+\s*:\s*-?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?\s*(?:,|(?=\})))*\}\/\d+$/i;

const IPV4 = /^(?:(?:25[0-5]|2[0-4]\d|1?\d?\d)\.){3}(?:25[0-5]|2[0-4]\d|1?\d?\d)$/;
const IPV6 = /^(?=.*:)[0-9a-f:.]+$/i;

/** `inet` and `cidr`: an IPv4 or IPv6 address with an optional prefix length. */
function encodeAddress(text: string): Encoded {
  const trimmed = text.trim();
  const [address, prefix, ...rest] = trimmed.split("/");
  if (rest.length > 0 || !address) return fail("not_an_address");
  const v4 = IPV4.test(address);
  if (!v4 && !(IPV6.test(address) && (address.match(/::/g)?.length ?? 0) <= 1)) {
    return fail("not_an_address");
  }
  if (prefix !== undefined) {
    const bits = Number(prefix);
    if (!/^\d+$/.test(prefix) || bits > (v4 ? 32 : 128)) return fail("not_an_address");
  }
  return ok(trimmed);
}

function encodeMac(text: string, octets: 6 | 8): Encoded {
  const trimmed = text.trim();
  const hex = trimmed.replace(/[:\-.]/g, "");
  return /^[0-9a-f]+$/i.test(hex) && hex.length === octets * 2
    ? ok(trimmed)
    : fail("not_an_address");
}

/** Range text passes through as typed; PostgreSQL parses it and answers `INVALID_INPUT_SYNTAX`. */
function encodeRange(text: string): Encoded {
  const trimmed = text.trim();
  if (trimmed.toLowerCase() === "empty") return ok("empty");
  return /^[[(].*,.*[\])]$/s.test(trimmed) ? ok(trimmed) : fail("not_a_range");
}

function encodeMultirange(text: string): Encoded {
  const trimmed = text.trim();
  return /^\{.*\}$/s.test(trimmed) ? ok(trimmed) : fail("not_a_multirange");
}

function encodeScalar(scalar: ScalarPgKind, input: string | boolean): Encoded {
  const { kind } = scalar;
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
    case "time":
      return encodeTime(input, false);
    case "timetz":
      return encodeTime(input, true);
    case "uuid":
      return encodeUuid(input);
    case "vector":
      return encodeVector(input, scalar.dimensions);
    case "sparsevec":
      return SPARSEVEC.test(input.trim()) ? ok(input.trim()) : fail("not_a_vector");
    case "inet":
    case "cidr":
      return encodeAddress(input);
    case "macaddr":
      return encodeMac(input, 6);
    case "macaddr8":
      return encodeMac(input, 8);
    case "range":
      return encodeRange(input);
    case "multirange":
      return encodeMultirange(input);
    case "bytea":
      return encodeBytea(input);
    case "json":
      return encodeJson(input, scalar.binary ?? false);
    case "text":
      return ok(input);
  }
}

/**
 * `DEFAULT` by shape, not identity: a draft held in `$state` is a proxy of the frozen sentinel,
 * which is a different object with the same one key.
 */
export const isDefaultInput = (input: unknown): input is typeof DEFAULT =>
  typeof input === "object" &&
  input !== null &&
  !Array.isArray(input) &&
  (input as { $default?: unknown }).$default === true &&
  Object.keys(input).length === 1;
const isDefault = isDefaultInput;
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
  return encodeScalar(kind, input as string | boolean);
}

/**
 * The wire value for `input` in a column of `pgType`. `DEFAULT` is only valid for the whole cell,
 * never inside an array, and a masked cell can never be written (`MASKED_VALUE_WRITE`).
 */
export function encodeValue(pgType: string, input: CellInput | typeof MASKED): Encoded {
  return encodeAs(pgKind(pgType), input as CellInput, true);
}
