import { describe, expect, it } from "vitest";
import {
  daysInMonth,
  firstWeekday,
  formatTemporalParts,
  fromDateTimeLocalInput,
  getTemporalKind,
  inferTemporalKindFromValue,
  monthName,
  nowForKind,
  parseTemporalParts,
  toDateInputValue,
  toDateTimeLocalInputValue,
  toISOWithOffset,
  toTimeInputValue,
  yearOptions,
} from "#lib/utils/temporal-columns.ts";

describe("temporal-columns", () => {
  it("classifies backend data_type variants", () => {
    expect(getTemporalKind("date")).toBe("date");
    expect(getTemporalKind("timestamp")).toBe("timestamp");
    expect(getTemporalKind("timestamp without time zone")).toBe("timestamp");
    expect(getTemporalKind("timestamp(6)")).toBe("timestamp");
    expect(getTemporalKind("timestamptz")).toBe("timestamptz");
    expect(getTemporalKind("timestamp with time zone")).toBe("timestamptz");
    expect(getTemporalKind("time")).toBe("time");
    expect(getTemporalKind("time with time zone")).toBe("timetz");
    expect(getTemporalKind("interval")).toBe("interval");
    expect(getTemporalKind("uuid")).toBeNull();
  });

  it("infers kind from stored values when schema types are missing", () => {
    expect(inferTemporalKindFromValue("2026-02-23")).toBe("date");
    expect(inferTemporalKindFromValue("12:30:00")).toBe("time");
    expect(inferTemporalKindFromValue("2026-02-23T00:04:38")).toBe("timestamp");
    expect(inferTemporalKindFromValue("2026-02-23T00:04:38.180922+00:00")).toBe("timestamptz");
  });

  it("emits an offset ISO string for timestamptz Now", () => {
    const d = new Date(2026, 1, 23, 0, 4, 38, 180);
    const iso = toISOWithOffset(d);
    expect(iso).toMatch(/^2026-02-23T00:04:38\.180[+-]\d{2}:\d{2}$/);
    expect(nowForKind("timestamptz", d)).toBe(iso);
    expect(nowForKind("date", d)).toBe("2026-02-23");
  });

  it("round-trips picker values", () => {
    expect(toDateInputValue("2026-02-23")).toBe("2026-02-23");
    expect(toTimeInputValue("00:04")).toBe("00:04:00");
    expect(toDateTimeLocalInputValue("2026-02-23T00:04:38.180922+00:00")).toMatch(
      /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}$/
    );
    expect(fromDateTimeLocalInput("2026-02-23T00:04", "timestamp")).toBe("2026-02-23T00:04:00");
    expect(fromDateTimeLocalInput("2026-02-23T00:04:38", "timestamptz")).toMatch(
      /^2026-02-23T00:04:38(\.000)?[+-]\d{2}:\d{2}$/
    );
  });

  it("parses stored strings into picker parts and formats them back", () => {
    expect(parseTemporalParts("")).toBeNull();
    expect(parseTemporalParts(null)).toBeNull();
    expect(parseTemporalParts("not a date")).toBeNull();
    expect(parseTemporalParts("2026-02-23")).toEqual({
      year: 2026,
      month: 2,
      day: 23,
      hour: 0,
      minute: 0,
      second: 0,
    });
    expect(parseTemporalParts("2026-02-23T00:04:38")).toEqual({
      year: 2026,
      month: 2,
      day: 23,
      hour: 0,
      minute: 4,
      second: 38,
    });
    // Backend offset format parses without throwing the picker off.
    expect(parseTemporalParts("2026-02-23T00:04:38.180922+00:00")).not.toBeNull();

    const p = { year: 2026, month: 2, day: 23, hour: 0, minute: 4, second: 38 };
    expect(formatTemporalParts("date", p)).toBe("2026-02-23");
    expect(formatTemporalParts("time", p)).toBe("00:04:38");
    expect(formatTemporalParts("timestamp", p)).toBe("2026-02-23T00:04:38");
    expect(formatTemporalParts("timestamptz", p)).toMatch(
      /^2026-02-23T00:04:38(\.000)?[+-]\d{2}:\d{2}$/
    );
  });

  it("drives the calendar grid correctly", () => {
    expect(daysInMonth(2026, 2)).toBe(28);
    expect(daysInMonth(2024, 2)).toBe(29);
    expect(firstWeekday(2026, 2)).toBe(new Date(2026, 1, 1).getDay());
    expect(monthName(2)).toBe("February");
    const years = yearOptions(2026);
    expect(years[0]).toBe(2036);
    expect(years[years.length - 1]).toBe(1926);
  });
});
