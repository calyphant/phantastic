import { describe as group, expect, it } from "vitest";
import type { PolicyDefinition, PolicyOperand } from "#lib/api/index.ts";
import { checkPolicy, depth, describe, type PolicyExpression } from "./policy-ast.ts";

// Phase 5 task 12 (D21): the per-command rules, the limits, and a plain reading.

const capabilities = {
  expression_operators: [
    "=",
    "!=",
    "<",
    ">",
    "<=",
    ">=",
    "AND",
    "OR",
    "NOT",
    "IN",
    "IS NULL",
    "IS NOT NULL",
  ],
  operand_kinds: [
    "column",
    "literal",
    "auth_uid",
    "auth_jwt_claim",
    "current_user",
    "current_role",
  ],
  limits: { max_expression_depth: 12, jwt_claim_max_length: 128, literal_string_max_length: 4096 },
};
const col = (column: string): PolicyOperand => ({ kind: "column", column });
const lit = (value: string | number): PolicyOperand => ({ kind: "literal", value });
const owner: PolicyExpression = {
  operator: "=",
  left: col("owner_id"),
  right: { kind: "auth_uid" },
};
const codes = (definition: PolicyDefinition) =>
  checkPolicy(definition, capabilities).map((p) => `${p.path}:${p.code}`);

group("checkPolicy", () => {
  it.each([
    ["SELECT", { using: owner }, []],
    ["SELECT", {}, ["using:using_required"]],
    ["SELECT", { using: owner, with_check: owner }, ["with_check:with_check_refused"]],
    ["DELETE", { with_check: owner }, ["using:using_required", "with_check:with_check_refused"]],
    ["INSERT", { with_check: owner }, []],
    ["INSERT", { using: owner }, ["with_check:with_check_required", "using:using_refused"]],
    ["UPDATE", { using: owner }, []],
    ["ALL", {}, ["using:one_required"]],
  ] as const)("%s with %o", (command, sides, expected) => {
    expect(codes({ name: "p", command, ...sides })).toEqual(expected);
  });

  it("refuses a tree one past max_expression_depth", () => {
    let tree: PolicyExpression = owner;
    for (let i = 1; i < 12; i++) tree = { operator: "NOT", left: tree };
    expect(depth(tree)).toBe(12);
    expect(codes({ name: "p", command: "SELECT", using: tree })).toEqual([]);
    const deeper: PolicyExpression = { operator: "NOT", left: tree };
    expect(codes({ name: "p", command: "SELECT", using: deeper })).toContain("using:too_deep");
  });

  it("refuses a claim one past jwt_claim_max_length and a literal one past literal_string_max_length", () => {
    const claim: PolicyExpression = {
      operator: "=",
      left: col("tenant"),
      right: { kind: "auth_jwt_claim", claim: "c".repeat(129) },
    };
    expect(codes({ name: "p", command: "SELECT", using: claim })).toEqual([
      "using.right:claim_too_long",
    ]);
    const ok = { ...claim, right: { kind: "auth_jwt_claim" as const, claim: "c".repeat(128) } };
    expect(codes({ name: "p", command: "SELECT", using: ok })).toEqual([]);
    const literal: PolicyExpression = {
      operator: "=",
      left: col("note"),
      right: lit("x".repeat(4097)),
    };
    expect(codes({ name: "p", command: "SELECT", using: literal })).toEqual([
      "using.right:literal_too_long",
    ]);
  });

  it("takes IN with a list and refuses it without one", () => {
    const inList: PolicyExpression = {
      operator: "IN",
      left: col("status"),
      right: [lit("a"), lit("b")],
    };
    expect(codes({ name: "p", command: "SELECT", using: inList })).toEqual([]);
    expect(codes({ name: "p", command: "SELECT", using: { ...inList, right: [] } })).toEqual([
      "using.right:list_required",
    ]);
  });

  it("takes IS NULL with no right side, and asks for a missing operand elsewhere", () => {
    expect(
      codes({
        name: "p",
        command: "SELECT",
        using: { operator: "IS NULL", left: col("deleted_at") },
      })
    ).toEqual([]);
    expect(
      codes({ name: "p", command: "SELECT", using: { operator: "=", left: col("a") } })
    ).toEqual(["using.right:operand_missing"]);
  });
});

group("describe", () => {
  it("reads an expression plainly", () => {
    expect(describe(owner)).toBe("owner_id equals the signed-in user");
    expect(
      describe({
        operator: "AND",
        left: owner,
        right: { operator: "IN", left: col("status"), right: [lit("open"), lit(2)] },
      })
    ).toBe('owner_id equals the signed-in user and status is one of "open", 2');
    expect(describe({ operator: "IS NULL", left: col("deleted_at") })).toBe("deleted_at is empty");
  });
});
