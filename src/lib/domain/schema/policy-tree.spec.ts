import { describe, expect, it } from "vitest";
import type { TableDetailResponse } from "#lib/api/index.ts";
import {
  comparisonOperators,
  definitionOf,
  group,
  negate,
  newComparison,
  sidesFor,
  ungroup,
  withOperator,
} from "./policy-tree.ts";

// Phase 5 task 56 (D21): the edits the visual policy editor makes, each a new wire-shaped tree.

type Policy = NonNullable<TableDetailResponse["policies"]>[number];

describe("policy tree edits", () => {
  const owner = newComparison("owner_id");

  it("starts a condition as the column against the signed-in user", () => {
    expect(owner).toEqual({
      operator: "=",
      left: { kind: "column", column: "owner_id" },
      right: { kind: "auth_uid" },
    });
    expect(newComparison(undefined).left).toEqual({ kind: "current_user" });
  });

  it("groups into AND or OR and takes a side back out", () => {
    const joined = group(owner, "OR", "id");
    expect(joined.operator).toBe("OR");
    expect(joined.left).toBe(owner);
    expect(ungroup(joined, "left")).toBe(owner);
    expect(ungroup(joined, "right")).toEqual(newComparison("id"));
  });

  it("wraps in NOT and unwraps it", () => {
    const not = negate(owner);
    expect(not).toEqual({ operator: "NOT", left: owner, right: null });
    expect(ungroup(not)).toBe(owner);
  });

  it("reshapes the right side when the operator changes", () => {
    expect(withOperator(owner, "IS NULL")).toEqual({
      operator: "IS NULL",
      left: owner.left,
      right: null,
    });
    const literal = withOperator(owner, "!=");
    expect(literal.right).toEqual({ kind: "auth_uid" });
    const list = withOperator({ ...owner, right: { kind: "literal", value: "a" } }, "IN");
    expect(list.right).toEqual([{ kind: "literal", value: "a" }]);
    expect(withOperator(list, "=").right).toEqual({ kind: "literal", value: "a" });
    expect(withOperator(withOperator(owner, "IN"), "=").right).toEqual({
      kind: "literal",
      value: "",
    });
  });

  it("offers comparisons apart from the logical operators", () => {
    expect(comparisonOperators(["=", "AND", "OR", "NOT", "IN", "IS NULL"])).toEqual([
      "=",
      "IN",
      "IS NULL",
    ]);
  });
});

describe("sidesFor", () => {
  it.each([
    ["SELECT", { using: true, withCheck: false }],
    ["DELETE", { using: true, withCheck: false }],
    ["INSERT", { using: false, withCheck: true }],
    ["UPDATE", { using: true, withCheck: true }],
    ["ALL", { using: true, withCheck: true }],
  ] as const)("%s takes %o", (command, sides) => {
    expect(sidesFor(command)).toEqual(sides);
  });
});

describe("definitionOf", () => {
  const base: Policy = {
    name: "own",
    command: "SELECT",
    permissive: "PERMISSIVE",
    roles: ["authenticated"],
    using: "(owner_id = auth.uid())",
    editable_visual: true,
    source: "visual_editor",
    policy_ast: { using: newComparison("owner_id") },
  };

  it("fills the listed name, command, mode and roles around the stored tree", () => {
    expect(definitionOf(base)).toEqual({
      name: "own",
      command: "SELECT",
      mode: "PERMISSIVE",
      roles: ["authenticated"],
      using: newComparison("owner_id"),
      with_check: null,
    });
  });

  it("is null for a policy written in SQL or with no tree", () => {
    expect(definitionOf({ ...base, editable_visual: false })).toBeNull();
    expect(definitionOf({ ...base, policy_ast: null })).toBeNull();
    expect(definitionOf({ ...base, policy_ast: {} })).toBeNull();
  });
});
