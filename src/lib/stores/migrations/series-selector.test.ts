import { describe, expect, it } from "vitest";
import type {
  MigrationResponse,
  MigrationSeriesResponse,
  MigrationSeriesStatus,
} from "#lib/api/types.ts";
import {
  isSeriesSelectable,
  orderSeriesForSelector,
  resolveEffectiveSeriesId,
  resolveSelectorMode,
  toDisplayRows,
} from "./series-selector";

function makeSeries(overrides: Partial<MigrationSeriesResponse> = {}): MigrationSeriesResponse {
  return {
    id: "series-1",
    workspace_id: "ws",
    connection_id: "conn",
    name: "main",
    description: null,
    status: "active",
    base_migration_id: null,
    created_by: null,
    created_at: "2026-01-01T00:00:00Z",
    updated_at: "2026-01-01T00:00:00Z",
    archived_at: null,
    merged_at: null,
    retention_hold: false,
    is_active: true,
    retention_policy_state: {},
    deletion_policy_state: {},
    pending_count: 0,
    applied_count: 0,
    failed_count: 0,
    head_migration: null as unknown as MigrationResponse | null,
    tail_migration: null as unknown as MigrationResponse | null,
    conflict_summary: {},
    approval_summary: {},
    last_activity_at: null,
    migrations: [],
    merged_into_series_id: null,
    merged_into_migration_id: null,
    ...overrides,
  };
}

describe("isSeriesSelectable", () => {
  it("only active series are selectable", () => {
    const cases: Array<[MigrationSeriesStatus, boolean]> = [
      ["active", true],
      ["archived", false],
      ["merged", false],
      ["abandoned", false],
    ];
    for (const [status, expected] of cases) {
      expect(isSeriesSelectable(status)).toBe(expected);
    }
  });
});

describe("resolveSelectorMode", () => {
  it("locks to read-only when the caller disallows selection", () => {
    const series = [makeSeries()];
    expect(resolveSelectorMode(false, series)).toBe("read-only");
  });

  it("returns selectable when at least one active series exists", () => {
    const series = [makeSeries({ id: "a", status: "active" })];
    expect(resolveSelectorMode(true, series)).toBe("selectable");
  });

  it("collapses to read-only when no active series exists", () => {
    const series = [makeSeries({ id: "a", status: "archived" })];
    expect(resolveSelectorMode(true, series)).toBe("read-only");
  });

  it("collapses to read-only for an empty list", () => {
    expect(resolveSelectorMode(true, [])).toBe("read-only");
  });
});

describe("orderSeriesForSelector", () => {
  it("puts the active series first even if it sorts later alphabetically", () => {
    const series = [
      makeSeries({ id: "alpha", name: "alpha", status: "active" }),
      makeSeries({ id: "zebra", name: "zebra", status: "active" }),
    ];
    const ordered = orderSeriesForSelector(series, "zebra");
    expect(ordered.map((s) => s.id)).toEqual(["zebra", "alpha"]);
  });

  it("sinks archived/merged/abandoned below selectable ones", () => {
    const series = [
      makeSeries({ id: "arch", name: "aaa-archived", status: "archived" }),
      makeSeries({ id: "act", name: "zzz-active", status: "active" }),
    ];
    const ordered = orderSeriesForSelector(series, null);
    expect(ordered.map((s) => s.id)).toEqual(["act", "arch"]);
  });

  it("breaks ties alphabetically by name", () => {
    const series = [
      makeSeries({ id: "b", name: "beta", status: "active" }),
      makeSeries({ id: "a", name: "alpha", status: "active" }),
    ];
    const ordered = orderSeriesForSelector(series, null);
    expect(ordered.map((s) => s.id)).toEqual(["a", "b"]);
  });
});

describe("toDisplayRows", () => {
  it("marks active + selected + selectable per row", () => {
    const series = [
      makeSeries({ id: "a", name: "a", status: "active" }),
      makeSeries({ id: "b", name: "b", status: "archived" }),
    ];
    const rows = toDisplayRows(series, "a", "a");
    expect(rows).toEqual([
      {
        id: "a",
        name: "a",
        status: "active",
        isActive: true,
        isSelectable: true,
        isSelected: true,
        pendingCount: 0,
      },
      {
        id: "b",
        name: "b",
        status: "archived",
        isActive: false,
        isSelectable: false,
        isSelected: false,
        pendingCount: 0,
      },
    ]);
  });

  it("distinguishes selected from active when the user picked a non-active series", () => {
    const series = [
      makeSeries({ id: "act", name: "act", status: "active" }),
      makeSeries({ id: "arch", name: "arch", status: "archived" }),
    ];
    const rows = toDisplayRows(series, "act", "arch");
    const arch = rows.find((r) => r.id === "arch")!;
    expect(arch.isSelected).toBe(true);
    expect(arch.isSelectable).toBe(false);
    expect(arch.isActive).toBe(false);
  });
});

describe("resolveEffectiveSeriesId", () => {
  const active = makeSeries({ id: "act", status: "active" });
  const archived = makeSeries({ id: "arch", status: "archived" });
  const other = makeSeries({ id: "oth", status: "active" });

  it("returns the active series id in read-only mode regardless of request", () => {
    expect(
      resolveEffectiveSeriesId({
        mode: "read-only",
        activeSeriesId: "act",
        requestedSeriesId: "oth",
        series: [active, other],
      })
    ).toBe("act");
  });

  it("returns the active series id in selectable mode when no request was made", () => {
    expect(
      resolveEffectiveSeriesId({
        mode: "selectable",
        activeSeriesId: "act",
        requestedSeriesId: null,
        series: [active, other],
      })
    ).toBe("act");
  });

  it("returns the requested series id in selectable mode when it is active", () => {
    expect(
      resolveEffectiveSeriesId({
        mode: "selectable",
        activeSeriesId: "act",
        requestedSeriesId: "oth",
        series: [active, other],
      })
    ).toBe("oth");
  });

  it("falls back to active when the requested series is archived/merged/abandoned", () => {
    expect(
      resolveEffectiveSeriesId({
        mode: "selectable",
        activeSeriesId: "act",
        requestedSeriesId: "arch",
        series: [active, archived],
      })
    ).toBe("act");
  });

  it("falls back to active when the requested series is unknown", () => {
    expect(
      resolveEffectiveSeriesId({
        mode: "selectable",
        activeSeriesId: "act",
        requestedSeriesId: "ghost",
        series: [active],
      })
    ).toBe("act");
  });
});
