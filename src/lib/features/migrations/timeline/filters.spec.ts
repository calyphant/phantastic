import { describe, expect, it } from "vitest";
import { migrationRow, timeline } from "#lib/testing/api/fixtures/migrations.ts";
import { databaseHere, DEFAULT_FILTERS, filterRows, isFiltered, statusBucket } from "./filters.ts";

describe("timeline filters", () => {
  it("hides rows without reordering what remains", () => {
    const { shown, hidden } = filterRows(timeline, { ...DEFAULT_FILTERS, status: "pending" });
    const order = shown.map((row) => timeline.indexOf(row));
    expect(order).toEqual([...order].sort((a, b) => a - b));
    expect(shown.every((row) => row.execution_status === "pending")).toBe(true);
    expect(hidden).toBe(timeline.length - shown.length);
  });

  it("keeps only the active branch by default and every branch under All", () => {
    const active = filterRows(timeline, DEFAULT_FILTERS).shown;
    expect(active.some((row) => row.series_name === "billing-v2")).toBe(false);
    expect(active.some((row) => row.series_name === "spike-search")).toBe(false);
    expect(filterRows(timeline, { ...DEFAULT_FILTERS, scope: "all" }).hidden).toBe(0);
  });

  it("puts an unknown generated_by under other", () => {
    const shown = filterRows(timeline, { scope: "all", status: "all", origin: "other" }).shown;
    expect(shown.map((row) => row.generated_by)).toEqual(["unknown_writer_v9"]);
  });

  it("buckets statuses this build does not filter on as other", () => {
    expect(statusBucket(migrationRow(1, { execution_status: "superseded" }))).toBe("other");
    expect(statusBucket(migrationRow(1, { execution_status: "skipped" }))).toBe("other");
    expect(statusBucket(migrationRow(1))).toBe("pending");
  });

  it("knows when any filter is set", () => {
    expect(isFiltered(DEFAULT_FILTERS)).toBe(false);
    expect(isFiltered({ ...DEFAULT_FILTERS, origin: "ai" })).toBe(true);
  });
});

describe("databaseHere", () => {
  const shown = filterRows(timeline, DEFAULT_FILTERS).shown;

  it("follows the last applied, not rolled-back row of the active branch", () => {
    const index = databaseHere(shown, false);
    expect(index).not.toBeNull();
    const row = shown[index as number];
    expect(row.execution_status).toBe("applied");
    expect(row.rolled_back_at).toBeNull();
    expect(
      shown
        .slice((index as number) + 1)
        .some((r) => r.execution_status === "applied" && !r.rolled_back_at)
    ).toBe(false);
  });

  it("waits for the next page when the last loaded row is applied", () => {
    expect(databaseHere(timeline.slice(0, 100), true)).toBeNull();
    expect(databaseHere(timeline.slice(0, 100), false)).toBe(99);
  });

  it("sits above the first row when nothing is applied", () => {
    expect(databaseHere([migrationRow(1), migrationRow(2)], false)).toBe(-1);
    expect(databaseHere([], false)).toBeNull();
  });
});
