import { describe, expect, it } from "vitest";
import {
  conflictDiff,
  conflictDiffV1,
  migrationRow,
} from "#lib/testing/api/fixtures/migrations.ts";
import { isPartial, objectSummary, pendingName, schemasOf, severityOf } from "./conflicts.ts";

describe("conflict report reading", () => {
  it("offers the schemas the row names, first seen first, or public", () => {
    const row = migrationRow(1, {
      affected_objects: [
        { name: "a", operation: "add", schema_name: "sales", table_name: "t", type: "column" },
        { name: "b", operation: "add", schema_name: "public", table_name: "t", type: "column" },
        { name: "c", operation: "add", schema_name: "sales", table_name: "u", type: "column" },
      ],
    });
    expect(schemasOf(row)).toEqual(["sales", "public"]);
    expect(schemasOf(migrationRow(2, { affected_objects: [] }))).toEqual(["public"]);
  });

  it("summarises a full report and leaves a version 1 report's fields null", () => {
    const [full] = conflictDiff().conflicts_by_object[0]!.conflicts;
    expect(objectSummary(full!.pending_object)).toBe("alter_type column public.customers.email");
    expect(pendingName(full!)).toMatch(/^\d+ Billing change 10$/);
    const [legacy] = conflictDiffV1().conflicts_by_object[0]!.conflicts;
    expect(objectSummary(legacy!.pending_object)).toBeNull();
    expect(pendingName(legacy!)).toBeNull();
  });

  it("is partial when the projection is incomplete or skipped SQL", () => {
    expect(isPartial(conflictDiff())).toBe(false);
    expect(isPartial(conflictDiffV1())).toBe(true);
    expect(isPartial({ projection_complete: true, unsupported_sql_fragments: [{} as never] })).toBe(
      true
    );
  });

  it("words each severity, and an unknown one as blocking", () => {
    expect(severityOf("hard_block")).toEqual({ label: "Blocks apply", tone: "danger" });
    expect(severityOf("ordering").tone).toBe("warning");
    expect(severityOf("galaxy_brain")).toEqual({ label: "galaxy_brain", tone: "danger" });
  });
});
