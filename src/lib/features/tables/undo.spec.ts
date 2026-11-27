import { describe, expect, it } from "vitest";
import { column } from "#lib/testing/api/fixtures/tables.ts";
import { undoPlan } from "./undo.ts";

const columns = [
  column("id", "bigint"),
  column("age", "integer"),
  column("ssn", "text"),
  column("score", "numeric"),
];
const record = {
  identity: "lock:1",
  written: { id: "1", age: 40, score: "1.00" },
  replaced: { age: 36 },
  notUndoable: ["ssn"],
};

describe("undoPlan (D15)", () => {
  it("sends the replaced values as data and the written row as row_version", () => {
    expect(undoPlan(record, columns)).toEqual({
      update: { data: { age: 36 }, row_version: { id: "1", age: 40, score: "1.00" } },
      leftAsIs: ["ssn"],
    });
  });

  it("leaves a masked column out of data and names it", () => {
    const plan = undoPlan({ ...record, replaced: { age: 36 }, notUndoable: ["ssn"] }, columns);
    expect(plan?.update.data).not.toHaveProperty("ssn");
    expect(plan?.leftAsIs).toEqual(["ssn"]);
  });

  it("leaves out a column that is no longer writable, and has nothing to undo when all are", () => {
    const now = [column("id", "bigint"), column("age", "integer", { is_updatable: false })];
    expect(undoPlan(record, now)).toBeNull();
    expect(
      undoPlan({ ...record, replaced: { age: 36, score: "2.00" } }, [
        ...now,
        column("score", "numeric"),
      ])
    ).toEqual({
      update: { data: { score: "2.00" }, row_version: record.written },
      leftAsIs: ["ssn", "age"],
    });
  });

  it("leaves out a column the table no longer has, so the rest is still undone", () => {
    const dropped = columns.filter((c) => c.name !== "score");
    expect(undoPlan({ ...record, replaced: { age: 36, score: "2.00" } }, dropped)).toEqual({
      update: { data: { age: 36 }, row_version: record.written },
      leftAsIs: ["ssn", "score"],
    });
  });
});
