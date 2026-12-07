import { describe, expect, it } from "vitest";
import { partitionNames, projectedOf, schemaBlueprints } from "#lib/testing/api/fixtures/schema.ts";
import { filterRows, liveRows, partitionCount, projectedRows } from "./rows.ts";

// Phase 5 tasks 20 and 23: the list's rows and filters.

const live = liveRows(schemaBlueprints.public);
const all = { name: "", kind: "all" as const, showPartitions: true };

describe("Schema list rows", () => {
  it("hides partitions unless asked, and counts them", () => {
    expect(partitionCount(live)).toBe(12);
    const shown = filterRows(live, { ...all, showPartitions: false }).map((r) => r.name);
    expect(shown).toContain("measurements");
    expect(shown.some((n) => partitionNames.includes(n))).toBe(false);
    expect(filterRows(live, all).map((r) => r.name)).toEqual(
      expect.arrayContaining(partitionNames)
    );
  });

  it("names each partition's parent", () => {
    const partition = live.find((r) => r.name === "measurements_2026_03");
    expect(partition?.partitionOf).toBe("measurements");
    expect(live.find((r) => r.name === "measurements")?.isPartitioned).toBe(true);
  });

  it("keeps a missing estimate as null and zero as zero", () => {
    expect(live.find((r) => r.name === "b")?.estimate).toBeNull();
    expect(live.find((r) => r.name === "a")?.estimate).toBe(0);
  });

  it("filters by kind, Partitioned included, and by name", () => {
    const names = (kind: Parameters<typeof filterRows>[1]["kind"]) =>
      filterRows(live, { ...all, kind }).map((r) => r.name);
    expect(names("view")).toEqual(["active_users"]);
    expect(names("materialized_view")).toEqual(["daily_totals"]);
    expect(names("partitioned")).toEqual(["measurements"]);
    expect(filterRows(live, { ...all, name: "USER" }).map((r) => r.name)).toEqual([
      "users",
      "active_users",
    ]);
  });

  it("marks a projected table from the server's sources, and nothing else", () => {
    const rows = projectedRows(projectedOf("public"), schemaBlueprints.public);
    expect(rows?.find((r) => r.name === "users")?.changedBy).toEqual(["Add last_seen_at to users"]);
    expect(rows?.filter((r) => r.changedBy.length > 0)).toHaveLength(1);
    expect(rows?.find((r) => r.name === "measurements")?.isPartitioned).toBe(true);
  });

  it("reads `pending_projected_state: null` as nothing pending", () => {
    expect(projectedRows(projectedOf("sales"), schemaBlueprints.sales)).toBeNull();
  });
});
