// Durations, sizes, counts and money for display (C26). Each takes the viewer's locale and returns
// `null` for a value that is not a finite number, so a view shows its Unknown cell (C43) instead
// of "NaN". Counts and sizes may arrive as strings when they exceed 2^53; they are passed to
// `Intl` as decimal strings, which it formats exactly.

type Amount = number | string | bigint;

const DECIMAL = /^-?\d+(?:\.\d+)?$/;

/** A finite decimal as a string `Intl` formats exactly, or `null`. */
function decimal(value: Amount): `${number}` | null {
  if (typeof value === "bigint") return value.toString() as `${number}`;
  if (typeof value === "number")
    return Number.isFinite(value) ? (String(value) as `${number}`) : null;
  const trimmed = value.trim();
  return DECIMAL.test(trimmed) ? (trimmed as `${number}`) : null;
}

const UNITS = [
  ["day", 86_400_000],
  ["hour", 3_600_000],
  ["minute", 60_000],
  ["second", 1000],
] as const;

const unit = (locale: string, name: string, n: number, fraction = 0) =>
  new Intl.NumberFormat(locale, {
    style: "unit",
    unit: name,
    unitDisplay: "short",
    maximumFractionDigits: fraction,
  }).format(n);

/**
 * A duration in milliseconds: milliseconds below a second ("350 ms"), seconds with one decimal
 * below a minute ("1.5 s"), and above that the largest unit and the next one down ("2 min 5 s",
 * "1 hr"), leaving out a zero second part.
 */
export function formatDuration(ms: number, locale: string): string | null {
  if (!Number.isFinite(ms)) return null;
  const sign = ms < 0 ? "-" : "";
  const abs = Math.round(Math.abs(ms));
  if (abs < 1000) return sign + unit(locale, "millisecond", abs);
  if (abs < 60_000) return sign + unit(locale, "second", Math.floor(abs / 100) / 10, 1);
  const index = UNITS.findIndex(([, size]) => abs >= size);
  const [major, size] = UNITS[index];
  const [minor, minorSize] = UNITS[index + 1];
  const whole = Math.floor(abs / size);
  const rest = Math.floor((abs % size) / minorSize);
  const text = unit(locale, major, whole) + (rest > 0 ? ` ${unit(locale, minor, rest)}` : "");
  return sign + text;
}

const BYTE_UNITS = ["byte", "kilobyte", "megabyte", "gigabyte", "terabyte", "petabyte"] as const;

/** A size in bytes, in powers of 1024 with one decimal above a kilobyte ("1.5 MB"). */
export function formatBytes(bytes: Amount, locale: string): string | null {
  const exact = decimal(bytes);
  if (exact === null) return null;
  let value = Number(exact);
  let index = 0;
  while (Math.abs(value) >= 1024 && index < BYTE_UNITS.length - 1) {
    value /= 1024;
    index += 1;
  }
  return new Intl.NumberFormat(locale, {
    style: "unit",
    unit: BYTE_UNITS[index],
    // ICU's short form of a plain byte count is "512 byte"; the long form reads "512 bytes".
    unitDisplay: index === 0 ? "long" : "short",
    maximumFractionDigits: index === 0 ? 0 : 1,
  }).format(index === 0 ? exact : value);
}

/** A count, exact up to 10,000 and compact above it ("12K"), so wide numbers fit a cell. */
export function formatCount(count: Amount, locale: string): string | null {
  const exact = decimal(count);
  if (exact === null) return null;
  const compact = Math.abs(Number(exact)) >= 10_000;
  return new Intl.NumberFormat(locale, {
    notation: compact ? "compact" : "standard",
    maximumFractionDigits: compact ? 1 : 0,
  }).format(exact);
}

/**
 * Money from the API's `amount_minor`, an integer in the currency's minor unit (cents, kobo; see
 * `billing.md`), shown in the invoice currency. The decimal point is moved in the string, so a
 * large amount is never rounded through a float. JPY has no minor unit and is shown as is.
 */
export function formatMoney(amountMinor: Amount, currency: string, locale: string): string | null {
  const exact = decimal(amountMinor);
  if (exact === null || exact.includes(".")) return null;
  let format: Intl.NumberFormat;
  try {
    format = new Intl.NumberFormat(locale, { style: "currency", currency });
  } catch {
    return null;
  }
  const digits = format.resolvedOptions().maximumFractionDigits ?? 2;
  const negative = exact.startsWith("-");
  const magnitude = (negative ? exact.slice(1) : exact).padStart(digits + 1, "0");
  const major =
    digits === 0 ? magnitude : `${magnitude.slice(0, -digits)}.${magnitude.slice(-digits)}`;
  return format.format(`${negative ? "-" : ""}${major}` as `${number}`);
}
