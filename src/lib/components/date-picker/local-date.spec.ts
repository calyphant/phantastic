import { CalendarDate, today } from "@internationalized/date";
import { describe, expect, it } from "vitest";
import { endOfDayIso, formatLocalDate, isTodayOrPast, parseLocalDate } from "./local-date";

const march18 = new CalendarDate(2026, 3, 18);

describe("formatLocalDate", () => {
  it.each([
    ["en-US", "03/18/2026"],
    ["de", "18.03.2026"],
    ["en-GB", "18/03/2026"],
  ])("writes %s numerically", (locale, text) => {
    expect(formatLocalDate(march18, locale)).toBe(text);
  });
});

describe("parseLocalDate", () => {
  it.each(["en-US", "de", "en-GB", "ja"])("reads back what it wrote in %s", (locale) => {
    expect(parseLocalDate(formatLocalDate(march18, locale), locale)).toEqual(march18);
  });

  it("accepts ISO in any locale and loose separators in the locale's order", () => {
    expect(parseLocalDate("2026-03-18", "de")).toEqual(march18);
    expect(parseLocalDate(" 3/18/2026 ", "en-US")).toEqual(march18);
    expect(parseLocalDate("18-3-2026", "de")).toEqual(march18);
  });

  it.each(["", "18.03", "2026-02-30", "13/01/2026", "03/18/26", "today"])(
    "refuses %j instead of guessing",
    (text) => {
      expect(parseLocalDate(text, "en-US")).toBeNull();
    }
  );
});

describe("isTodayOrPast", () => {
  it("is true for today and earlier, false for tomorrow", () => {
    const now = today("UTC");
    expect(isTodayOrPast(now, "UTC")).toBe(true);
    expect(isTodayOrPast(now.subtract({ days: 1 }), "UTC")).toBe(true);
    expect(isTodayOrPast(now.add({ days: 1 }), "UTC")).toBe(false);
  });
});

describe("endOfDayIso", () => {
  it("is the last second of the day in the given zone", () => {
    const date = new CalendarDate(2026, 3, 18);
    expect(endOfDayIso(date, "UTC")).toBe("2026-03-18T23:59:59.000Z");
    expect(endOfDayIso(date, "Europe/Berlin")).toBe("2026-03-18T22:59:59.000Z");
    expect(endOfDayIso(date, "America/Los_Angeles")).toBe("2026-03-19T06:59:59.000Z");
  });

  it("follows a daylight saving change inside the day", () => {
    // Berlin moves to summer time on 2026-03-29, so that day ends at 21:59:59 UTC.
    expect(endOfDayIso(new CalendarDate(2026, 3, 29), "Europe/Berlin")).toBe(
      "2026-03-29T21:59:59.000Z"
    );
  });
});
