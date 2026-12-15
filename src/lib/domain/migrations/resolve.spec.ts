import { describe, expect, it } from "vitest";
import { migrationRow, SERIES } from "#lib/testing/api/fixtures/migrations.ts";
import { initialSplit, resolveStrategies, splitGroups, targetsFor } from "./resolve.ts";

const summary = (options: string[]) =>
  ({
    has_conflicts: true,
    count: 1,
    severity: "hard_block",
    summary: null,
    codes: [],
    options,
  }) as never;

describe("resolveStrategies", () => {
  it("keeps the six strategies the row offers, in a stable order, and drops other codes", () => {
    const row = migrationRow(1, {
      conflicts_summary: summary(["skip", "apply_predecessor_first", "rebase", "accept"]),
    });
    expect(resolveStrategies(row)).toEqual(["accept", "rebase", "skip"]);
  });

  it("falls back to the report's options, and drops split without parsed statements", () => {
    expect(resolveStrategies(migrationRow(1), ["split", "squash"])).toEqual(["squash"]);
    const parsed = migrationRow(1, { statements: [{ index: 0, sql: "SELECT 1" }] });
    expect(resolveStrategies(parsed, ["split", "squash"])).toEqual(["squash", "split"]);
  });
});

describe("targetsFor", () => {
  it("offers pending rows of the same series, not the row itself", () => {
    const row = migrationRow(1, { series_id: SERIES.main.id });
    const pending = [
      row,
      migrationRow(2, { series_id: SERIES.main.id, execution_status: "pending" }),
      migrationRow(3, { series_id: SERIES.billing.id, execution_status: "pending" }),
      migrationRow(4, { series_id: SERIES.main.id, execution_status: "applied" }),
    ];
    expect(targetsFor(row, pending).map((r) => r.id)).toEqual([pending[1]!.id]);
  });
});

describe("splitGroups", () => {
  const statements = [{ index: 0 }, { index: 1 }, { index: 2 }];

  it("sends each group's statement indexes in order with trimmed labels", () => {
    const draft = { ...initialSplit(statements), labels: [" Add ", "Backfill"] };
    expect(splitGroups(statements, draft)).toEqual({
      ok: true,
      groups: [
        { label: "Add", statement_indexes: [0] },
        { label: "Backfill", statement_indexes: [1, 2] },
      ],
    });
  });

  it("names what is wrong with a draft", () => {
    const base = initialSplit(statements);
    expect(splitGroups(statements, { ...base, labels: ["only"] })).toEqual({
      ok: false,
      problem: "group_count",
    });
    expect(splitGroups(statements, base)).toEqual({ ok: false, problem: "label" });
    expect(
      splitGroups(statements, { labels: ["a", "b"], assignment: { 0: 0, 1: 0, 2: 0 } })
    ).toEqual({ ok: false, problem: "empty_group" });
    expect(splitGroups(statements, { labels: ["a", "b"], assignment: { 0: 0, 1: 1 } })).toEqual({
      ok: false,
      problem: "unassigned",
    });
  });
});
