import { describe, expect, it } from "vitest";
import { offsetAt, wallClock, zonedIso } from "./zone";

const AUCKLAND = "Pacific/Auckland";

describe("zonedIso", () => {
  it("sends a wall-clock time with the zone's offset at that moment", () => {
    // NZDT (+13:00) in January, NZST (+12:00) in July.
    expect(zonedIso("2026-01-15", "09:30:00", AUCKLAND)).toBe("2026-01-15T09:30:00+13:00");
    expect(zonedIso("2026-07-15", "09:30:00", AUCKLAND)).toBe("2026-07-15T09:30:00+12:00");
  });

  it("keeps the clock time on each side of the April change in Auckland", () => {
    // Clocks go back from 03:00 NZDT to 02:00 NZST on 2026-04-05.
    expect(zonedIso("2026-04-05", "01:30:00", AUCKLAND)).toBe("2026-04-05T01:30:00+13:00");
    expect(zonedIso("2026-04-05", "04:00:00", AUCKLAND)).toBe("2026-04-05T04:00:00+12:00");
  });

  it("moves a time skipped in September forward by the gap", () => {
    // 02:00 to 03:00 does not exist on 2026-09-27 in Auckland.
    expect(zonedIso("2026-09-27", "02:30:00", AUCKLAND)).toBe("2026-09-27T03:30:00+13:00");
  });

  it("keeps fraction digits and refuses a malformed date or time", () => {
    expect(zonedIso("2026-01-15", "09:30:00.123", "UTC")).toBe("2026-01-15T09:30:00.123+00:00");
    expect(zonedIso("15/01/2026", "09:30", "UTC")).toBeNull();
    expect(zonedIso("2026-01-15", "9:30", "UTC")).toBeNull();
  });
});

describe("wallClock", () => {
  it("reads a UTC instant as Auckland's clock", () => {
    expect(wallClock("2026-03-04T03:06:07.123000+00:00", AUCKLAND)).toEqual({
      date: "2026-03-04",
      time: "16:06:07.123000",
    });
    expect(offsetAt(Date.parse("2026-07-01T00:00:00Z"), AUCKLAND)).toBe(720);
  });
});
