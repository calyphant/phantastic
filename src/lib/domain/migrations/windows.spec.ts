import { describe, expect, it } from "vitest";
import { applyWindows } from "#lib/testing/api/fixtures/migrations.ts";
import {
  isWorkspaceWindow,
  minutesOf,
  shortTime,
  weekdayNames,
  windowRiskLabel,
  windowSegments,
  windowTimeProblem,
} from "./windows.ts";

// Phase 6 tasks 51 and 52 (D21): days 0 is Monday, an end before the start crosses midnight and
// is drawn on two days, and equal times are refused before anything is sent.

describe("weekdayNames", () => {
  it("starts on Monday", () => {
    const names = weekdayNames();
    expect(names).toHaveLength(7);
    expect(names[0]).toMatch(/Mon/i);
    expect(names[6]).toMatch(/Sun/i);
  });
});

describe("shortTime and minutesOf", () => {
  it("reads HH:MM:SS as a clock time and minutes after midnight", () => {
    expect(shortTime("02:00:00")).toBe("02:00");
    expect(shortTime("22:30:00")).toBe("22:30");
    expect(minutesOf("02:00:00")).toBe(120);
    expect(minutesOf("22:00:00")).toBe(1320);
    expect(minutesOf("not a time")).toBeNull();
  });
});

describe("windowSegments", () => {
  it("draws a same-day window on one day only", () => {
    const segments = windowSegments(applyWindows[1]);
    expect(segments).toEqual([
      { day: 0, startMinutes: 120, endMinutes: 360, overnight: false },
      { day: 1, startMinutes: 120, endMinutes: 360, overnight: false },
      { day: 2, startMinutes: 120, endMinutes: 360, overnight: false },
      { day: 3, startMinutes: 120, endMinutes: 360, overnight: false },
      { day: 4, startMinutes: 120, endMinutes: 360, overnight: false },
    ]);
  });

  it("draws an overnight window on two days, Sunday night into Monday", () => {
    const segments = windowSegments(applyWindows[0]);
    expect(segments).toEqual([
      { day: 0, startMinutes: 1320, endMinutes: 1440, overnight: false },
      { day: 1, startMinutes: 0, endMinutes: 120, overnight: true },
      { day: 6, startMinutes: 1320, endMinutes: 1440, overnight: false },
      { day: 0, startMinutes: 0, endMinutes: 120, overnight: true },
    ]);
  });
});

describe("isWorkspaceWindow", () => {
  it("is workspace-wide only when the window names no connection", () => {
    expect(isWorkspaceWindow(applyWindows[2])).toBe(true);
    expect(isWorkspaceWindow(applyWindows[0])).toBe(false);
    expect(isWorkspaceWindow(applyWindows[1])).toBe(false);
  });
});

describe("windowRiskLabel", () => {
  it("words the levels it governs, and says all when it governs every level", () => {
    expect(windowRiskLabel(["risky", "destructive"])).toBe("Risky, Destructive");
    expect(windowRiskLabel(["security_sensitive"])).toBe("Security sensitive");
    expect(windowRiskLabel([])).toBe("All risk levels");
  });
});

describe("windowTimeProblem", () => {
  it("refuses equal times and allows different ones", () => {
    expect(windowTimeProblem("02:00", "02:00")).toBe("Start and end times must be different.");
    expect(windowTimeProblem("22:00", "02:00")).toBeNull();
    expect(windowTimeProblem("", "02:00")).toBeNull();
  });
});
