// Sequence numbers arrive and leave as digit strings (Phase 5 D25), so a `bigint` sequence's
// bounds stay exact. They are compared with `BigInt` and formatted from the digits, never turned
// into a JS number, which loses precision past 2^53.

const PATTERN = /^-?[0-9]{1,19}$/;
const INT8_MIN = -9223372036854775808n;
const INT8_MAX = 9223372036854775807n;

/** A digit string within the `bigint` range, as the server's pattern and Postgres accept it. */
export function isInt8(text: string): boolean {
  if (!PATTERN.test(text)) return false;
  const value = BigInt(text);
  return value >= INT8_MIN && value <= INT8_MAX;
}

/** Negative, zero or positive as `a` is less than, equal to or greater than `b`. Both must be `isInt8`. */
export function compareInt8(a: string, b: string): -1 | 0 | 1 {
  const x = BigInt(a);
  const y = BigInt(b);
  return x < y ? -1 : x > y ? 1 : 0;
}

/** Digit grouping in the locale, exact to the last digit. */
export function formatInt8(text: string, locale: string): string {
  return new Intl.NumberFormat(locale).format(BigInt(text));
}
