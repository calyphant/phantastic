// Timestamps from the API are ISO 8601 strings (`2026-07-04T09:18:12.013426+00:00`). Every view
// formats them here, in the viewer's zone and locale, so none interpolates a raw one (C26, archive
// entry `raw-timestamp-rendered-without-formatting.md`). Keep the raw value on `<time datetime>`.

const ISO =
  /^\d{4}-\d{2}-\d{2}(?:[T ]\d{2}:\d{2}(?::\d{2}(?:\.\d{1,9})?)?(?:Z|[+-]\d{2}(?::?\d{2})?)?)?$/i;

/** The instant an ISO 8601 string names, or `null` when it is not one. `Date.parse` alone accepts far more. */
export function parseIso(iso: string | null | undefined): Date | null {
  if (typeof iso !== "string" || !ISO.test(iso.trim())) return null;
  const date = new Date(iso.trim().replace(" ", "T"));
  return Number.isNaN(date.getTime()) ? null : date;
}

function zoneOrDefault(zone: string | undefined): string | undefined {
  if (!zone) return undefined;
  try {
    new Intl.DateTimeFormat("en", { timeZone: zone });
    return zone;
  } catch {
    // An unknown zone name (a stale preference) falls back to the browser's zone rather than
    // failing every timestamp on the page.
    return undefined;
  }
}

/**
 * The date and time in `zone` (an IANA name; the browser's zone when absent or unknown), with
 * the zone's short name so a reader across zones knows which clock it is. `null` for anything
 * that is not an ISO timestamp, never "Invalid Date".
 */
export function formatAbsolute(
  iso: string | null | undefined,
  zone: string | undefined,
  locale: string
): string | null {
  const date = parseIso(iso);
  if (!date) return null;
  const timeZone = zoneOrDefault(zone);
  // `dateStyle` cannot be combined with `timeZoneName`, so the zone's name is read separately.
  const when = new Intl.DateTimeFormat(locale, {
    dateStyle: "medium",
    timeStyle: "short",
    timeZone,
  });
  const name = new Intl.DateTimeFormat(locale, { timeZone, timeZoneName: "short" })
    .formatToParts(date)
    .find((part) => part.type === "timeZoneName")?.value;
  return name ? `${when.format(date)} ${name}` : when.format(date);
}

const STEPS: Array<[Intl.RelativeTimeFormatUnit, number]> = [
  ["second", 60],
  ["minute", 60],
  ["hour", 24],
  ["day", 30],
  ["month", 12],
  ["year", Number.POSITIVE_INFINITY],
];

/**
 * How long ago or how far ahead `iso` is from `now` ("3 minutes ago", "in 2 days", "now"), in
 * the largest unit that is at least one. `null` for anything that is not an ISO timestamp.
 */
export function formatRelative(
  iso: string | null | undefined,
  now: Date | number,
  locale: string
): string | null {
  const date = parseIso(iso);
  const reference = typeof now === "number" ? now : now.getTime();
  if (!date || !Number.isFinite(reference)) return null;
  let value = (date.getTime() - reference) / 1000;
  const format = new Intl.RelativeTimeFormat(locale, { numeric: "auto" });
  for (const [unit, size] of STEPS) {
    if (Math.abs(value) < size) return format.format(Math.trunc(value), unit);
    value /= size;
  }
  return null;
}
