// A `timestamptz` is entered as a wall-clock time in the viewer's zone and sent with that zone's
// offset at that moment (spreadsheet.md, "Field editors"), so a value typed across a daylight
// saving change keeps the clock time the person meant.

/** The browser's IANA zone. */
export const browserZone = (): string => Intl.DateTimeFormat().resolvedOptions().timeZone;

/** The zone's offset from UTC, in minutes, at an instant. */
export function offsetAt(utcMs: number, zone: string): number {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat("en-US", {
      timeZone: zone,
      hourCycle: "h23",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
    })
      .formatToParts(new Date(utcMs))
      .map((part) => [part.type, part.value])
  );
  const asUtc = Date.UTC(
    Number(parts.year),
    Number(parts.month) - 1,
    Number(parts.day),
    Number(parts.hour),
    Number(parts.minute),
    Number(parts.second)
  );
  return Math.round((asUtc - Math.floor(utcMs / 1000) * 1000) / 60_000);
}

const pad = (n: number, width = 2) => String(Math.abs(n)).padStart(width, "0");

/** `+13:00` style text for an offset in minutes. */
export const offsetText = (minutes: number): string =>
  `${minutes < 0 ? "-" : "+"}${pad(Math.trunc(Math.abs(minutes) / 60))}:${pad(Math.abs(minutes) % 60)}`;

const LOCAL = /^(\d{4})-(\d{2})-(\d{2})$/;
const CLOCK = /^(\d{2}):(\d{2})(?::(\d{2})(\.\d{1,6})?)?$/;

/**
 * The ISO text for a wall-clock date and time in `zone`, with the offset that zone has at that
 * moment. A time that does not exist there (the hour skipped in spring) moves forward by the gap,
 * as PostgreSQL would place it. `null` when the date or time is not in the expected form.
 */
export function zonedIso(date: string, time: string, zone: string): string | null {
  const d = LOCAL.exec(date.trim());
  const t = CLOCK.exec(time.trim());
  if (!d || !t) return null;
  const [year, month, day] = d.slice(1).map(Number);
  const [hour, minute, second = 0] = [t[1], t[2], t[3]].map((p) => Number(p ?? 0));
  const fraction = t[4] ?? "";
  const local = Date.UTC(year, month - 1, day, hour, minute, second);
  // The offsets in force a day either side cover any change between them. An offset is right when
  // the instant it gives has that same offset; in an overlap both are, and the earlier instant
  // (the larger offset) is taken. In a gap neither is: the instant from the smaller offset falls
  // after the change, which reads as the clock time moved forward by the gap.
  const candidates = [
    ...new Set([offsetAt(local - 86_400_000, zone), offsetAt(local + 86_400_000, zone)]),
  ];
  const valid = candidates.filter((o) => offsetAt(local - o * 60_000, zone) === o);
  const chosen = valid.length > 0 ? Math.max(...valid) : Math.min(...candidates);
  const instant = local - chosen * 60_000;
  const offset = offsetAt(instant, zone);
  const shown = new Date(instant + offset * 60_000);
  const wall = `${shown.getUTCFullYear()}-${pad(shown.getUTCMonth() + 1)}-${pad(shown.getUTCDate())}T${pad(shown.getUTCHours())}:${pad(shown.getUTCMinutes())}:${pad(shown.getUTCSeconds())}`;
  return `${wall}${fraction}${offsetText(offset)}`;
}

/** The wall-clock date and time of an ISO instant in `zone`, keeping its fraction digits. */
export function wallClock(iso: string, zone: string): { date: string; time: string } | null {
  const instant = Date.parse(iso);
  if (Number.isNaN(instant)) return null;
  const fraction = /\d{2}:\d{2}:\d{2}(\.\d+)/.exec(iso)?.[1] ?? "";
  const shown = new Date(instant + offsetAt(instant, zone) * 60_000);
  return {
    date: `${shown.getUTCFullYear()}-${pad(shown.getUTCMonth() + 1)}-${pad(shown.getUTCDate())}`,
    time: `${pad(shown.getUTCHours())}:${pad(shown.getUTCMinutes())}:${pad(shown.getUTCSeconds())}${fraction}`,
  };
}
