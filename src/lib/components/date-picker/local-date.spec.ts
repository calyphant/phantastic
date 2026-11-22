import { CalendarDate } from "@internationalized/date";
import { describe, expect, it } from "vitest";
import { formatLocalDate, parseLocalDate } from "./local-date";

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
