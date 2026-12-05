import type {
  PolicyCommand,
  PolicyDefinition,
  PolicyExpressionInput,
  PolicyExpressionOperator,
  PolicyOperand,
  TableDetailResponse,
} from "#lib/api/index.ts";

// Building a policy expression tree in the visual editor (Phase 5 task 56, D21). Every edit
// returns a new tree, so the panel's draft is a plain value the flow sends as is; the shapes are
// the wire's `PolicyExpression` and `PolicyOperand`, never SQL (C1).

export type PolicyExpression = PolicyExpressionInput;
export type PolicyNode = PolicyExpression | PolicyOperand;

/** The operators that join two conditions; `NOT` wraps one and is added or removed as a group. */
export const LOGICAL_OPERATORS = ["AND", "OR"] as const satisfies PolicyExpressionOperator[];
const UNARY: readonly PolicyExpressionOperator[] = ["IS NULL", "IS NOT NULL"];

export const isExpression = (node: unknown): node is PolicyExpression =>
  typeof node === "object" && node !== null && "operator" in node;

export const isLogical = (node: PolicyExpression): boolean =>
  node.operator === "AND" || node.operator === "OR" || node.operator === "NOT";

/** The operators a comparison may switch between: every offered one but the logical three. */
export const comparisonOperators = (
  offered: readonly string[]
): readonly PolicyExpressionOperator[] =>
  (offered as PolicyExpressionOperator[]).filter((op) => !["AND", "OR", "NOT"].includes(op));

/** A new comparison: the first column against the signed-in user, the common row-owner rule. */
export function newComparison(column: string | undefined): PolicyExpression {
  return {
    operator: "=",
    left: column ? { kind: "column", column } : { kind: "current_user" },
    right: { kind: "auth_uid" },
  };
}

/** Join a condition with a new one under `AND` or `OR`. */
export function group(
  node: PolicyExpression,
  operator: "AND" | "OR",
  column: string | undefined
): PolicyExpression {
  return { operator, left: node, right: newComparison(column) };
}

/** Wrap a condition in `NOT`. */
export const negate = (node: PolicyExpression): PolicyExpression => ({
  operator: "NOT",
  left: node,
  right: null,
});

/**
 * Take a condition out of its group: a `NOT` gives back what it wraps, an `AND` or `OR` gives
 * back the side that stays when the other is removed.
 */
export function ungroup(node: PolicyExpression, keep: "left" | "right" = "left"): PolicyExpression {
  const side = keep === "left" ? node.left : node.right;
  return isExpression(side) ? side : node;
}

/**
 * Switch a comparison's operator, reshaping its right side: `IS NULL` takes none, `IN` takes a
 * list of literals, every other operator one operand.
 */
export function withOperator(
  node: PolicyExpression,
  operator: PolicyExpressionOperator
): PolicyExpression {
  if (UNARY.includes(operator)) return { operator, left: node.left, right: null };
  if (operator === "IN") {
    const right = node.right;
    const list = Array.isArray(right)
      ? right
      : right && !isExpression(right) && right.kind === "literal"
        ? [right]
        : [];
    return { operator, left: node.left, right: list };
  }
  const right = node.right;
  const one: PolicyOperand =
    Array.isArray(right) && right[0]
      ? right[0]
      : right && !Array.isArray(right) && !isExpression(right)
        ? right
        : { kind: "literal", value: "" };
  return { operator, left: node.left, right: one };
}

/** The sides a command takes (schema-editor.md, `POST /policies`). */
export function sidesFor(command: PolicyCommand): { using: boolean; withCheck: boolean } {
  switch (command) {
    case "SELECT":
    case "DELETE":
      return { using: true, withCheck: false };
    case "INSERT":
      return { using: false, withCheck: true };
    case "UPDATE":
    case "ALL":
      return { using: true, withCheck: true };
  }
}

type PolicyInfo = NonNullable<TableDetailResponse["policies"]>[number];

/**
 * The definition a listed policy was built from, for editing it: `policy_ast` with the listed
 * name, command and mode filled in where the stored tree leaves them out. `null` when the policy
 * has no tree (written in SQL), which is shown read-only.
 */
export function definitionOf(policy: PolicyInfo): PolicyDefinition | null {
  const ast = policy.policy_ast;
  if (!policy.editable_visual || !ast || (!ast.using && !ast.with_check)) return null;
  return {
    name: policy.name,
    command: ast.command ?? policy.command,
    mode: ast.mode ?? policy.permissive,
    roles: ast.roles ?? policy.roles ?? [],
    using: (ast.using as PolicyExpression | null | undefined) ?? null,
    with_check: (ast.with_check as PolicyExpression | null | undefined) ?? null,
  };
}
