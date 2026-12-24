import { describe, expect, it } from "vitest";
import { migrationRow } from "#lib/testing/api/fixtures/migrations.ts";
import { failingMigrations, pendingOnActive } from "./apply-all.ts";

describe("pendingOnActive", () => {
  it("keeps pending rows of the active branch, in order", () => {
    const rows = [
      migrationRow(1, { execution_status: "applied" }),
      migrationRow(2, { execution_status: "pending" }),
      migrationRow(3, { execution_status: "pending", is_active_series: false }),
      migrationRow(4, { execution_status: "failed" }),
      migrationRow(5, { execution_status: "pending" }),
    ];
    expect(pendingOnActive(rows).map((row) => row.id)).toEqual([rows[1]!.id, rows[4]!.id]);
  });
});

describe("failingMigrations", () => {
  const conflict = (pending: Record<string, unknown> | null, incoming: string | null = null) =>
    ({
      pending_migration: pending,
      incoming_migration: incoming === null ? null : { label: incoming },
    }) as never;

  it("names each pending migration once, by version and label", () => {
    expect(
      failingMigrations([
        conflict({ version: "20261101", label: "Add note" }),
        conflict({ version: "20261101", label: "Add note" }),
        conflict({ version: "20261102", label: null }),
        conflict(null, "Drop orders"),
        conflict(null),
      ])
    ).toEqual(["20261101 Add note", "20261102", "Drop orders"]);
  });
});
