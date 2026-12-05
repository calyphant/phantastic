import { describe, expect, it } from "vitest";
import { emptyChoice } from "../columns/choice.ts";
import {
  checkTable,
  emptyTable,
  newColumn,
  nextKey,
  toCreateTableBody,
  type TableDraft,
} from "./table-draft.ts";

// Phase 5 task 64 (D22): every part of New table in one body, foreign keys only in
// `foreign_keys`, no index `concurrently`, and the rules checked before the preview.

function full(): TableDraft {
  const draft = emptyTable();
  draft.name = "projects";
  draft.columns.push(
    { ...newColumn("owner_id"), type: emptyChoice("bigint"), nullable: false },
    { ...newColumn("budget"), type: { ...emptyChoice("numeric"), precision: 12, scale: 2 } },
    { ...newColumn("embedding"), type: { ...emptyChoice("vector"), dimensions: 1536 } }
  );
  draft.foreignKeys.push({
    key: nextKey(),
    name: "projects_owner_fk",
    refSchema: "public",
    refTable: "users",
    pairs: [{ column: "owner_id", ref: "id" }],
    onDelete: "CASCADE",
    onUpdate: "NO ACTION",
  });
  draft.indexes.push({
    key: nextKey(),
    name: "projects_owner_idx",
    columns: ["owner_id"],
    method: "btree",
    unique: false,
    predicate: " budget > 0 ",
  });
  draft.uniques.push({ key: nextKey(), name: "projects_owner_key", columns: ["owner_id"] });
  draft.checks.push(
    { key: nextKey(), name: "budget_positive", column: "budget", operator: ">=", value: "0" },
    { key: nextKey(), name: "owner_set", column: "owner_id", operator: "IS NOT NULL", value: "" }
  );
  draft.rls = {
    enabled: true,
    forced: true,
    policies: [
      {
        name: "own",
        command: "SELECT",
        mode: "PERMISSIVE",
        roles: [],
        using: {
          operator: "=",
          left: { kind: "column", column: "owner_id" },
          right: { kind: "auth_uid" },
        },
        with_check: null,
      },
    ],
  };
  return draft;
}

describe("toCreateTableBody", () => {
  it("builds one body with every part", () => {
    const body = toCreateTableBody(full(), "public");
    expect(body.schema_name).toBe("public");
    expect(body.table_name).toBe("projects");
    expect(body.columns).toEqual([
      {
        name: "id",
        data_type: "uuid",
        nullable: false,
        unique: false,
        primary_key: true,
        default: "auto_uuid",
        comment: null,
      },
      {
        name: "owner_id",
        data_type: "bigint",
        nullable: false,
        unique: false,
        primary_key: false,
        default: null,
        comment: null,
      },
      {
        name: "budget",
        data_type: "numeric(12,2)",
        nullable: true,
        unique: false,
        primary_key: false,
        default: null,
        comment: null,
      },
      {
        name: "embedding",
        data_type: "vector",
        vector_dimensions: 1536,
        nullable: true,
        unique: false,
        primary_key: false,
        default: null,
        comment: null,
      },
    ]);
    expect(body.foreign_keys).toEqual([
      {
        name: "projects_owner_fk",
        columns: ["owner_id"],
        ref_schema: "public",
        ref_table: "users",
        ref_columns: ["id"],
        on_delete: "CASCADE",
        on_update: "NO ACTION",
      },
    ]);
    expect(body).not.toHaveProperty("table_foreign_keys");
    expect(body.indexes?.[0]).toEqual({
      name: "projects_owner_idx",
      columns: ["owner_id"],
      method: "btree",
      unique: false,
      predicate: "budget > 0",
    });
    expect(body.indexes?.[0]).not.toHaveProperty("concurrently");
    expect(body.unique_constraints).toEqual([
      { name: "projects_owner_key", columns: ["owner_id"] },
    ]);
    expect(body.check_constraints).toEqual([
      { name: "budget_positive", column_name: "budget", constraint: { operator: ">=", value: 0 } },
      { name: "owner_set", column_name: "owner_id", constraint: { operator: "IS NOT NULL" } },
    ]);
    expect(body.rls).toMatchObject({ enabled: true, forced: true });
    expect(body.rls?.policies).toHaveLength(1);
    expect(body).not.toHaveProperty("composite_pk");
  });

  it("sends two or more key columns as composite_pk, none as primary_key", () => {
    const draft = emptyTable();
    draft.name = "memberships";
    draft.columns = [
      { ...newColumn("team_id"), type: emptyChoice("bigint"), primaryKey: true },
      { ...newColumn("user_id"), type: emptyChoice("bigint"), primaryKey: true },
    ];
    const body = toCreateTableBody(draft, "public");
    expect(body.composite_pk).toEqual(["team_id", "user_id"]);
    expect(body.columns?.every((c) => c.primary_key === false && c.nullable === false)).toBe(true);
  });

  it("sends no rls while row-level security is off", () => {
    const draft = full();
    draft.rls.enabled = false;
    expect(toCreateTableBody(draft, "public").rls).toBeNull();
  });
});

describe("checkTable", () => {
  it("passes a complete draft", () => {
    expect(checkTable(full())).toEqual({});
  });

  it("names each section that the server would refuse", () => {
    const draft = full();
    draft.name = "bad name";
    draft.columns.push({ ...newColumn("owner_id") });
    draft.foreignKeys[0]!.refTable = "";
    draft.indexes[0]!.columns = ["missing"];
    draft.uniques[0]!.name = "";
    draft.checks[0]!.value = " ";
    draft.rls.policies[0]!.name = "";
    expect(checkTable(draft)).toEqual({
      table_name: true,
      column_repeated: true,
      foreign_key: true,
      index: true,
      unique: true,
      check: true,
      policy_name: true,
    });
  });

  it("asks for at least one named column", () => {
    const draft = emptyTable();
    draft.name = "t";
    draft.columns = [];
    expect(checkTable(draft)).toEqual({ no_columns: true });
    draft.columns = [newColumn("")];
    expect(checkTable(draft)).toEqual({ column_name: true });
  });
});
