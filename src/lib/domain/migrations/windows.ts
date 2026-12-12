import type { ApplyWindowResponse } from "#lib/api/index.ts";
import { riskEntry } from "#lib/components/badges/risk.ts";
import { getLocale } from "#paraglide/runtime.js";
import { m } from "#paraglide/messages.js";

// Apply windows (Phase 6 tasks 51 and 52, D21). `days_of_week` 0 is Monday; an end before the
// start crosses midnight, so the window is drawn on two days; equal times are refused before
// anything is sent. A window with no connection is workspace-wide.

/** Monday-first weekday names in the viewer's locale (2026-01-05 was a Monday). */
export function weekdayNames(): string[] {
  const format = new Intl.DateTimeFormat(getLocale(), { weekday: "short" });
  return Array.from({ length: 7 }, (_, day) =>
    format.format(new Date(Date.UTC(2026, 0, 5 + day)))
  );
}

/** "02:00:00" reads "02:00"; a value the server did not shape is shown as given. */
export function shortTime(time: string): string {
  const match = /^(\d{2}):(\d{2})/.exec(time);
  return match ? `${match[1]}:${match[2]}` : time;
}

/** Minutes after midnight, or null when the time is not shaped like "HH:MM:SS". */
export function minutesOf(time: string): number | null {
  const match = /^(\d{2}):(\d{2}):(\d{2})$/.exec(time);
  if (!match) return null;
  return Number(match[1]) * 60 + Number(match[2]);
}

export interface WindowSegment {
  /** The day the segment is drawn on, 0 Monday to 6 Sunday. */
  day: number;
  /** Minutes after midnight the segment starts and ends. */
  startMinutes: number;
  endMinutes: number;
  /** The window crosses midnight into this segment's day. */
  overnight: boolean;
}

/**
 * The grid segments of one window, in the order returned. A same-day window is one segment per
 * day; an overnight window is two: the day it starts, up to midnight, and the next day from
 * midnight. Equal times have no length, so they draw as one degenerate segment on the day itself
 * and the editor refuses them before sending.
 */
export function windowSegments(window: ApplyWindowResponse): WindowSegment[] {
  const start = minutesOf(window.start_time);
  const end = minutesOf(window.end_time);
  if (start === null || end === null) return [];
  const segments: WindowSegment[] = [];
  for (const day of window.days_of_week) {
    if (end > start) {
      segments.push({ day, startMinutes: start, endMinutes: end, overnight: false });
    } else if (end < start) {
      segments.push({ day, startMinutes: start, endMinutes: 24 * 60, overnight: false });
      segments.push({
        day: (day + 1) % 7,
        startMinutes: 0,
        endMinutes: end,
        overnight: true,
      });
    } else {
      segments.push({ day, startMinutes: start, endMinutes: end, overnight: false });
    }
  }
  return segments;
}

/** A window with no connection applies to every connection in the workspace (D21). */
export function isWorkspaceWindow(window: ApplyWindowResponse): boolean {
  return window.connection_id === null;
}

/** The risk levels a window governs, worded, or null when it governs every level. */
export function windowRiskLabel(levels: ApplyWindowResponse["applies_to_risk_levels"]): string {
  return levels.length === 0
    ? m.governance_windows_all_risks()
    : levels.map((level) => riskEntry(level).entry.label()).join(", ");
}

/** Why the editor cannot send these times, or null when they can be sent. */
export function windowTimeProblem(start: string, end: string): string | null {
  if (start === "" || end === "") return null;
  return start === end ? m.governance_window_equal_times() : null;
}
