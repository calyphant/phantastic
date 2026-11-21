import { describe, expect, it } from "vitest";
import { formatAbsolute, formatRelative, parseIso } from "./time";

// ICU puts narrow no-break spaces in some formats; compare with plain spaces.
const plain = (text: string | null) => text?.replace(/\s/g, " ") ?? null;

describe("parseIso", () => {
  it("reads the backend's microsecond timestamps and refuses what is not ISO 8601", () => {
    expect(parseIso("2026-07-04T09:18:12.013426+00:00")?.toISOString()).toBe(
      "2026-07-04T09:18:12.013Z"
    );
    for (const bad of ["", "yesterday", "07/04/2026", "2026-13-01T00:00:00Z", null, undefined]) {
      expect(parseIso(bad)).toBeNull();
    }
  });
});

describe("formatAbsolute", () => {
  it("shows the same instant in UTC and in Pacific/Auckland, each with its zone", () => {
    const iso = "2026-07-04T09:18:12.013426+00:00";
    expect(plain(formatAbsolute(iso, "UTC", "en-US"))).toBe("Jul 4, 2026, 9:18 AM UTC");
    expect(plain(formatAbsolute(iso, "Pacific/Auckland", "en-US"))).toBe(
      "Jul 4, 2026, 9:18 PM GMT+12"
    );
  });

  it("crosses a DST boundary without losing or repeating an hour", () => {
    // America/New_York springs forward at 02:00 local on 2026-03-08 (07:00 UTC).
    expect(plain(formatAbsolute("2026-03-08T06:30:00Z", "America/New_York", "en-US"))).toBe(
      "Mar 8, 2026, 1:30 AM EST"
    );
    expect(plain(formatAbsolute("2026-03-08T07:30:00Z", "America/New_York", "en-US"))).toBe(
      "Mar 8, 2026, 3:30 AM EDT"
    );
  });

  it("uses the locale's own form", () => {
    expect(plain(formatAbsolute("2026-07-04T09:18:00Z", "UTC", "de"))).toBe(
      "04.07.2026, 09:18 UTC"
    );
  });

  it("returns null for anything that is not a timestamp, never Invalid Date", () => {
    expect(formatAbsolute("not a date", "UTC", "en-US")).toBeNull();
    expect(formatAbsolute(null, "UTC", "en-US")).toBeNull();
  });

  it("falls back to the browser's zone when the zone name is unknown", () => {
    expect(formatAbsolute("2026-07-04T09:18:00Z", "Mars/Olympus", "en-US")).toEqual(
      formatAbsolute("2026-07-04T09:18:00Z", undefined, "en-US")
    );
  });
});

describe("formatRelative", () => {
  const now = Date.parse("2026-07-04T12:00:00Z");

  it.each([
    ["2026-07-04T12:00:00Z", "now"],
    ["2026-07-04T11:59:30Z", "30 seconds ago"],
    ["2026-07-04T11:57:00Z", "3 minutes ago"],
    ["2026-07-04T15:00:00Z", "in 3 hours"],
    ["2026-07-03T12:00:00Z", "yesterday"],
    ["2026-07-06T12:00:00Z", "in 2 days"],
    ["2026-04-04T12:00:00Z", "3 months ago"],
    ["2028-08-01T12:00:00Z", "in 2 years"],
  ])("%s is %j", (iso, text) => {
    expect(formatRelative(iso, now, "en-US")).toBe(text);
  });

  it("returns null for invalid input or an invalid now", () => {
    expect(formatRelative("soon", now, "en-US")).toBeNull();
    expect(formatRelative("2026-07-04T12:00:00Z", Number.NaN, "en-US")).toBeNull();
  });
});
