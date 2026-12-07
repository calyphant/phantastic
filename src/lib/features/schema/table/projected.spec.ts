import { describe, expect, it } from "vitest";
import { projectedTableOf } from "#lib/testing/api/fixtures/schema.ts";
import { tableDetails } from "#lib/testing/api/fixtures/tables.ts";
import { projectedView } from "./projected.ts";

describe("projectedView", () => {
  it("says nothing is pending when the projected state is null", () => {
    const view = projectedView(projectedTableOf(tableDetails.orders), "public", "orders");
    expect(view.kind).toBe("nothing");
    expect(view.live.map((c) => c.name)).toEqual(
      (tableDetails.orders.columns ?? []).map((c) => c.name)
    );
  });

  it("marks only the columns a pending migration's source names", () => {
    const view = projectedView(projectedTableOf(tableDetails.users), "public", "users");
    if (view.kind !== "pending") throw new Error(view.kind);
    const added = view.projected.find((c) => c.name === "last_seen_at");
    expect(added?.changedBy).toEqual(["Add last_seen_at to users"]);
    expect(view.projected.filter((c) => c.changedBy.length > 0)).toHaveLength(1);
    expect(view.live.some((c) => c.name === "last_seen_at")).toBe(false);
  });

  it("falls back to the version, and ignores sources that are not migrations", () => {
    const response = projectedTableOf(tableDetails.users);
    const table = response.pending_projected_state!.tables[0];
    const [source] = table.columns.at(-1)!.sources;
    table.columns[0].sources = [
      { ...source, migration_label: null },
      { ...source, source_type: "live_schema", migration_label: "Not a migration" },
    ];
    const view = projectedView(response, "public", "users");
    if (view.kind !== "pending") throw new Error(view.kind);
    expect(view.projected[0].changedBy).toEqual([source.migration_version]);
  });

  it("says the table is absent when the pending state does not hold it", () => {
    const response = projectedTableOf(tableDetails.users);
    response.pending_projected_state!.tables = [];
    expect(projectedView(response, "public", "users").kind).toBe("absent");
  });
});
