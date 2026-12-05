import type { PolicyProblem } from "#lib/domain/schema/policy-ast.ts";
import { m } from "#paraglide/messages.js";

// What each policy problem says where it lands (Phase 5 task 56, D21).

export function problemText(problem: PolicyProblem): string {
  switch (problem.code) {
    case "using_required":
      return m.policy_problem_using_required();
    case "with_check_required":
      return m.policy_problem_with_check_required();
    case "one_required":
      return m.policy_problem_one_required();
    case "using_refused":
      return m.policy_problem_using_refused();
    case "with_check_refused":
      return m.policy_problem_with_check_refused();
    case "too_deep":
      return m.policy_problem_too_deep({ limit: problem.limit });
    case "claim_too_long":
      return m.policy_problem_claim_too_long({ limit: problem.limit });
    case "literal_too_long":
      return m.policy_problem_literal_too_long({ limit: problem.limit });
    case "operand_missing":
      return m.policy_problem_operand_missing();
    case "list_required":
      return m.policy_problem_list_required();
    case "operator_unsupported":
      return m.policy_problem_operator_unsupported();
    case "operand_unsupported":
      return m.policy_problem_operand_unsupported();
  }
}
