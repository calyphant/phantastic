import type {
  PolicyCapabilities,
  PolicyCommand,
  PolicyDefinition,
  PolicyExpressionInput,
  PolicyExpressionOperator,
  PolicyOperand,
} from "#lib/api/index.ts";
import { m } from "#paraglide/messages.js";

// The policy expression tree the visual editor builds (Phase 5 task 12, D21), checked as the
// person builds it against `GET /schema/policy-capabilities`: the per-command rules and the
// limits. The server checks the same and answers `400`; this only says so sooner, by path, so
// each problem lands on the node that caused it.

export type PolicyExpression = PolicyExpressionInput;
export type { PolicyDefinition, PolicyOperand };
type Node = PolicyExpression | PolicyOperand;
type Side = "using" | "with_check";

/** The limits `policy-capabilities` sends; a missing limit is not enforced here. */
interface PolicyLimits {
  max_expression_depth?: number;
  jwt_claim_max_length?: number;
  literal_string_max_length?: number;
}

export type PolicyProblem =
  | { path: string; code: "using_required" | "with_check_required" | "one_required" }
  | { path: string; code: "using_refused" | "with_check_refused" }
  | { path: string; code: "too_deep"; limit: number }
  | { path: string; code: "claim_too_long"; limit: number }
  | { path: string; code: "literal_too_long"; limit: number }
  | { path: string; code: "operand_missing" }
  | { path: string; code: "list_required" }
  | { path: string; code: "operator_unsupported" | "operand_unsupported" };

const LOGICAL = new Set<PolicyExpressionOperator>(["AND", "OR", "NOT"]);
const UNARY = new Set<PolicyExpressionOperator>(["IS NULL", "IS NOT NULL", "NOT"]);

const isExpression = (node: unknown): node is PolicyExpression =>
  typeof node === "object" && node !== null && "operator" in node;

/**
 * How many expression levels deep the tree goes: a comparison of two operands is 1, and each
 * level of `AND`, `OR` or `NOT` around it adds 1. Operands add nothing.
 */
export function depth(node: Node | readonly PolicyOperand[] | null | undefined): number {
  if (!node || Array.isArray(node)) return 0;
  if (!isExpression(node)) return 0;
  const sides = [node.left, node.right] as (Node | readonly PolicyOperand[] | null | undefined)[];
  return 1 + Math.max(0, ...sides.map(depth));
}

/** The per-command rules (schema-editor.md, `POST /policies`): which sides a command needs. */
function commandProblems(definition: PolicyDefinition): PolicyProblem[] {
  const command: PolicyCommand = definition.command ?? "ALL";
  const using = definition.using ?? null;
  const check = definition.with_check ?? null;
  switch (command) {
    case "SELECT":
    case "DELETE":
      return [
        ...(using ? [] : [{ path: "using", code: "using_required" } as const]),
        ...(check ? [{ path: "with_check", code: "with_check_refused" } as const] : []),
      ];
    case "INSERT":
      return [
        ...(check ? [] : [{ path: "with_check", code: "with_check_required" } as const]),
        ...(using ? [{ path: "using", code: "using_refused" } as const] : []),
      ];
    case "UPDATE":
    case "ALL":
      return using || check ? [] : [{ path: "using", code: "one_required" }];
  }
}

function nodeProblems(
  node: Node | readonly PolicyOperand[] | null | undefined,
  path: string,
  capabilities: Pick<PolicyCapabilities, "expression_operators" | "operand_kinds">,
  limits: PolicyLimits
): PolicyProblem[] {
  if (!node) return [];
  if (Array.isArray(node)) {
    return node.flatMap((item, i) => nodeProblems(item, `${path}.${i}`, capabilities, limits));
  }
  if (!isExpression(node)) {
    const operand = node as PolicyOperand;
    const out: PolicyProblem[] = [];
    if (!capabilities.operand_kinds.includes(operand.kind)) {
      out.push({ path, code: "operand_unsupported" });
    }
    const claimLimit = limits.jwt_claim_max_length;
    if (
      operand.kind === "auth_jwt_claim" &&
      claimLimit &&
      (operand.claim ?? "").length > claimLimit
    ) {
      out.push({ path, code: "claim_too_long", limit: claimLimit });
    }
    const literalLimit = limits.literal_string_max_length;
    if (
      operand.kind === "literal" &&
      literalLimit &&
      typeof operand.value === "string" &&
      operand.value.length > literalLimit
    ) {
      out.push({ path, code: "literal_too_long", limit: literalLimit });
    }
    return out;
  }
  const out: PolicyProblem[] = [];
  if (!capabilities.expression_operators.includes(node.operator)) {
    out.push({ path, code: "operator_unsupported" });
  }
  if (node.left === null || node.left === undefined)
    out.push({ path: `${path}.left`, code: "operand_missing" });
  if (node.operator === "IN") {
    if (!Array.isArray(node.right) || node.right.length === 0) {
      out.push({ path: `${path}.right`, code: "list_required" });
    }
  } else if (!UNARY.has(node.operator) && (node.right === null || node.right === undefined)) {
    out.push({ path: `${path}.right`, code: "operand_missing" });
  }
  out.push(...nodeProblems(node.left, `${path}.left`, capabilities, limits));
  if (!UNARY.has(node.operator) || LOGICAL.has(node.operator)) {
    out.push(...nodeProblems(node.right, `${path}.right`, capabilities, limits));
  }
  return out;
}

/** Every problem with a policy, by dotted path (`using.left.right`), before it is previewed. */
export function checkPolicy(
  definition: PolicyDefinition,
  capabilities: Pick<PolicyCapabilities, "expression_operators" | "operand_kinds" | "limits">
): PolicyProblem[] {
  const limits = capabilities.limits as PolicyLimits;
  const problems = commandProblems(definition);
  for (const side of ["using", "with_check"] as const satisfies readonly Side[]) {
    const tree = definition[side];
    if (!tree) continue;
    const max = limits.max_expression_depth;
    if (max && depth(tree) > max) problems.push({ path: side, code: "too_deep", limit: max });
    problems.push(...nodeProblems(tree, side, capabilities, limits));
  }
  return problems;
}

const OPERATORS: Record<PolicyExpressionOperator, (a: { left: string; right: string }) => string> =
  {
    AND: m.policy_read_and,
    OR: m.policy_read_or,
    NOT: m.policy_read_not,
    "=": m.policy_read_eq,
    "!=": m.policy_read_neq,
    ">": m.policy_read_gt,
    ">=": m.policy_read_gte,
    "<": m.policy_read_lt,
    "<=": m.policy_read_lte,
    "IS NULL": m.policy_read_is_null,
    "IS NOT NULL": m.policy_read_is_not_null,
    IN: m.policy_read_in,
  };

function operandText(operand: PolicyOperand): string {
  switch (operand.kind) {
    case "column":
      return operand.column ?? "?";
    case "literal":
      return operand.value === null || operand.value === undefined
        ? "NULL"
        : typeof operand.value === "string"
          ? `"${operand.value}"`
          : String(operand.value);
    case "auth_uid":
      return m.policy_read_auth_uid();
    case "auth_jwt_claim":
      return m.policy_read_claim({ claim: operand.claim ?? "?" });
    case "current_user":
      return m.policy_read_current_user();
    case "current_role":
      return m.policy_read_current_role();
  }
}

/** A plain reading of an expression: "owner_id equals the signed-in user". */
export function describe(node: Node | readonly PolicyOperand[] | null | undefined): string {
  if (!node) return "?";
  if (Array.isArray(node)) return node.map((item) => describe(item)).join(", ");
  if (!isExpression(node)) return operandText(node as PolicyOperand);
  const left = describe(node.left);
  const right = node.right === null || node.right === undefined ? "" : describe(node.right);
  return OPERATORS[node.operator]({ left, right });
}
