import { CalendarDate, getLocalTimeZone, today } from "@internationalized/date";

type Part = "year" | "month" | "day";

// The numeric date as the locale writes it (03/18/2026 in en-US, 18.03.2026 in de). The same form
// is shown and accepted, so whatever the field displays can be typed back.
const formatter = (locale: string) =>
  new Intl.DateTimeFormat(locale, {
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    timeZone: "UTC",
  });

/** A calendar date in the locale's numeric form. No time zone applies: it is a date, not a moment. */
export function formatLocalDate(date: CalendarDate, locale: string): string {
  return formatter(locale).format(date.toDate("UTC"));
}

/** The order of year, month and day in the locale's numeric form. */
function partOrder(locale: string): Part[] {
  return formatter(locale)
    .formatToParts(new Date(Date.UTC(2026, 10, 22)))
    .map((part) => part.type)
    .filter((type): type is Part => type === "year" || type === "month" || type === "day");
}

/**
 * Read a typed date: ISO `YYYY-MM-DD`, or the locale's numeric form with any separator. Returns
 * `null` for anything else, including dates that do not exist (2026-02-30), so a typo is never
 * silently moved to another day.
 */
export function parseLocalDate(text: string, locale: string): CalendarDate | null {
  const trimmed = text.trim();
  const iso = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(trimmed);
  const numbers = iso
    ? { year: iso[1], month: iso[2], day: iso[3] }
    : (() => {
        const groups = trimmed.split(/[^\d]+/).filter(Boolean);
        const order = partOrder(locale);
        if (groups.length !== 3 || order.length !== 3) return null;
        return Object.fromEntries(order.map((part, index) => [part, groups[index]])) as Record<
          Part,
          string
        >;
      })();
  if (!numbers || numbers.year.length !== 4) return null;
  const [year, month, day] = [numbers.year, numbers.month, numbers.day].map(Number);
  if (month < 1 || month > 12 || day < 1) return null;
  const date = new CalendarDate(year, month, day);
  // CalendarDate constrains out-of-range days to the month's end; a changed day means it did not exist.
  return date.day === day && date.month === month ? date : null;
}

/** Whether a date is today or earlier in the given time zone (the viewer's by default). */
export function isTodayOrPast(date: CalendarDate, timeZone: string = getLocalTimeZone()): boolean {
  return date.compare(today(timeZone)) <= 0;
}

/**
 * The last second of a date in the given time zone (the viewer's by default), as an ISO instant.
 * An expiry picked as a day means "through that day" where the viewer is, not midnight UTC.
 */
export function endOfDayIso(date: CalendarDate, timeZone: string = getLocalTimeZone()): string {
  return new Date(date.add({ days: 1 }).toDate(timeZone).getTime() - 1000).toISOString();
}
