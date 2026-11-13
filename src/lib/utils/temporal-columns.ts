export type TemporalKind = "date" | "time" | "timetz" | "timestamp" | "timestamptz" | "interval";

export function normalizeDataType(dataType: string | null | undefined): string {
  if (!dataType) return "";
  return dataType.trim().toLowerCase().replace(/\s+/g, " ");
}

export function getTemporalKind(dataType: string | null | undefined): TemporalKind | null {
  const t = normalizeDataType(dataType);
  if (!t) return null;
  const base = t.split("(")[0]?.trim() ?? t;
  if (base === "date") return "date";
  if (base === "interval") return "interval";
  if (/(timestamptz|timestamptz|timestamp with time zone|timestamptz)/.test(t))
    return "timestamptz";
  if (t === "timestamptz" || t.startsWith("timestamptz(")) return "timestamptz";
  if (t.includes("with time zone") && t.includes("timestamp")) return "timestamptz";
  if (t.includes("time with time zone") || base === "timetz" || base.startsWith("timetz"))
    return "timetz";
  if (base === "timestamp" || base.startsWith("timestamp") || t.includes("without time zone"))
    return "timestamp";
  if (base === "time" || base.startsWith("time")) return "time";
  return null;
}

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const TIME_RE = /^\d{2}:\d{2}(:\d{2}(\.\d{1,6})?)?(\s*[+-]\d{2}:?\d{2}|z)?$/i;
const DATETIME_RE =
  /^\d{4}-\d{2}-\d{2}[t ]\d{2}:\d{2}(:\d{2}(\.\d{1,6})?)?(\s*(z|[+-]\d{2}:?\d{2}(:?\d{2})?))?$/i;

export function inferTemporalKindFromValue(value: unknown): TemporalKind | null {
  if (typeof value !== "string") return null;
  const v = value.trim();
  if (!v || v === "NULL") return null;
  if (DATE_RE.test(v)) return "date";
  if (TIME_RE.test(v) && !DATETIME_RE.test(v)) return "time";
  if (DATETIME_RE.test(v)) {
    if (/z|[+-]\d{2}:?\d{2}/i.test(v)) return "timestamptz";
    return "timestamp";
  }
  return null;
}

export function resolveTemporalKind(
  dataType: string | null | undefined,
  value: unknown
): TemporalKind | null {
  return getTemporalKind(dataType) ?? inferTemporalKindFromValue(value);
}

function pad(n: number, len = 2): string {
  return String(n).padStart(len, "0");
}

export function toISOWithOffset(date: Date): string {
  const offsetMin = -date.getTimezoneOffset();
  const sign = offsetMin >= 0 ? "+" : "-";
  const abs = Math.abs(offsetMin);
  const hh = pad(Math.floor(abs / 60));
  const mm = pad(abs % 60);
  const ms = date.getMilliseconds();
  const msPart = ms > 0 ? `.${String(ms).padStart(3, "0")}` : "";
  return (
    `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}` +
    `T${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}${msPart}${sign}${hh}:${mm}`
  );
}

export function nowForKind(kind: TemporalKind, now = new Date()): string {
  if (kind === "date")
    return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
  if (kind === "time" || kind === "timetz")
    return `${pad(now.getHours())}:${pad(now.getMinutes())}:${pad(now.getSeconds())}`;
  if (kind === "timestamp") {
    return (
      `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}` +
      `T${pad(now.getHours())}:${pad(now.getMinutes())}:${pad(now.getSeconds())}`
    );
  }
  if (kind === "timestamptz") return toISOWithOffset(now);
  return "";
}

function toLocalParts(date: Date): string {
  return (
    `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}` +
    `T${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}`
  );
}

export function toDateInputValue(value: unknown): string {
  if (value == null) return "";
  const s = String(value).trim();
  if (!s) return "";
  if (DATE_RE.test(s)) return s;
  const d = new Date(s);
  if (Number.isNaN(d.getTime())) return "";
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

export function toTimeInputValue(value: unknown): string {
  if (value == null) return "";
  const s = String(value).trim();
  if (!s) return "";
  const m = s.match(/^(\d{2}):(\d{2})(?::(\d{2}))?/);
  if (m) return `${m[1]}:${m[2]}:${m[3] ?? "00"}`;
  const d = new Date(s);
  if (Number.isNaN(d.getTime())) return "";
  return `${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
}

export function toDateTimeLocalInputValue(value: unknown): string {
  if (value == null) return "";
  const s = String(value).trim();
  if (!s) return "";
  const m = s.match(/^(\d{4}-\d{2}-\d{2})[t ](\d{2}:\d{2}(?::\d{2})?)/);
  if (m) {
    const time = m[2].length === 5 ? `${m[2]}:00` : m[2];
    return `${m[1]}T${time}`;
  }
  const d = new Date(s);
  if (Number.isNaN(d.getTime())) return "";
  return toLocalParts(d).slice(0, 16) + ":00";
}

export function fromDateTimeLocalInput(picker: string, kind: TemporalKind): string {
  const t = picker.trim();
  if (!t) return "";
  const withSecs = t.length === 16 ? `${t}:00` : t;
  if (kind === "timestamptz") {
    const d = new Date(withSecs);
    if (Number.isNaN(d.getTime())) return t;
    return toISOWithOffset(d);
  }
  return withSecs;
}

export interface TemporalParts {
  year: number;
  month: number;
  day: number;
  hour: number;
  minute: number;
  second: number;
}

export function pad2(n: number): string {
  return String(n).padStart(2, "0");
}

const DATE_PARTS_RE = /^(\d{4})-(\d{2})-(\d{2})$/;
const TIME_PARTS_RE = /^(\d{2}):(\d{2})(?::(\d{2}))?/;
const DATETIME_PARTS_RE = /^(\d{4})-(\d{2})-(\d{2})[t ](\d{2}):(\d{2})(?::(\d{2}))?/;

function validDate(y: number, mo: number, d: number): boolean {
  if (mo < 1 || mo > 12 || d < 1 || d > 31) return false;
  const dt = new Date(y, mo - 1, d);
  return dt.getFullYear() === y && dt.getMonth() === mo - 1 && dt.getDate() === d;
}

export function parseTemporalParts(value: unknown): TemporalParts | null {
  if (value == null) return null;
  const s = String(value).trim();
  if (!s) return null;
  let m = s.match(DATETIME_PARTS_RE);
  if (m) {
    const y = Number(m[1]);
    const mo = Number(m[2]);
    const d = Number(m[3]);
    if (!validDate(y, mo, d)) return null;
    return {
      year: y,
      month: mo,
      day: d,
      hour: Number(m[4]),
      minute: Number(m[5]),
      second: Number(m[6] ?? "0"),
    };
  }
  m = s.match(DATE_PARTS_RE);
  if (m) {
    const y = Number(m[1]);
    const mo = Number(m[2]);
    const d = Number(m[3]);
    if (!validDate(y, mo, d)) return null;
    return { year: y, month: mo, day: d, hour: 0, minute: 0, second: 0 };
  }
  m = s.match(TIME_PARTS_RE);
  if (m && !DATETIME_PARTS_RE.test(s)) {
    const now = new Date();
    return {
      year: now.getFullYear(),
      month: now.getMonth() + 1,
      day: now.getDate(),
      hour: Number(m[1]),
      minute: Number(m[2]),
      second: Number(m[3] ?? "0"),
    };
  }
  const d = new Date(s);
  if (Number.isNaN(d.getTime())) return null;
  return {
    year: d.getFullYear(),
    month: d.getMonth() + 1,
    day: d.getDate(),
    hour: d.getHours(),
    minute: d.getMinutes(),
    second: d.getSeconds(),
  };
}

export function formatTemporalParts(kind: TemporalKind, p: TemporalParts): string {
  const date = `${p.year}-${pad2(p.month)}-${pad2(p.day)}`;
  const time = `${pad2(p.hour)}:${pad2(p.minute)}:${pad2(p.second)}`;
  if (kind === "date") return date;
  if (kind === "time" || kind === "timetz") return time;
  if (kind === "timestamp") return `${date}T${time}`;
  if (kind === "timestamptz")
    return toISOWithOffset(new Date(p.year, p.month - 1, p.day, p.hour, p.minute, p.second));
  return "";
}

export function nowParts(date = new Date()): TemporalParts {
  return {
    year: date.getFullYear(),
    month: date.getMonth() + 1,
    day: date.getDate(),
    hour: date.getHours(),
    minute: date.getMinutes(),
    second: date.getSeconds(),
  };
}

export function daysInMonth(year: number, month: number): number {
  return new Date(year, month, 0).getDate();
}

export function firstWeekday(year: number, month: number): number {
  return new Date(year, month - 1, 1).getDay();
}

const MONTH_NAMES = [
  "January",
  "February",
  "March",
  "April",
  "May",
  "June",
  "July",
  "August",
  "September",
  "October",
  "November",
  "December",
];

export function monthName(month: number): string {
  return MONTH_NAMES[month - 1] ?? "";
}

export function yearOptions(centerYear: number, back = 100, forward = 10): number[] {
  // Most-recent first: the menu opens on the years users actually pick, with
  // older years a scroll away. Bits-ui Select also type-aheads, so typing
  // "19…" jumps straight into the archive end of the list.
  const out: number[] = [];
  for (let y = centerYear + forward; y >= centerYear - back; y--) out.push(y);
  return out;
}
