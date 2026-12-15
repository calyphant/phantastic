import type { PromotionRunResponse } from "#lib/api/index.ts";

// The promotion wizard's step (Phase 6 task 67, D27). The step comes from the run, not from
// memory: a reload re-reads the run and lands on the same step. `draft` and `blocked` show the
// drift check, `ready` without `target_migration_id` on its items shows Import, `ready` with
// them shows Apply, `applying` follows the frames, and the terminal states show their outcome.

export type PromotionStep = "drift" | "import" | "apply" | "outcome";

export const PROMOTION_STEPS: readonly PromotionStep[] = ["drift", "import", "apply"];

/** The run statuses after which nothing more can happen to the run. */
export const TERMINAL_PROMOTION_STATUSES: readonly PromotionRunResponse["status"][] = [
  "applied",
  "failed",
  "failed_partial",
  "cancelled",
  "cancelled_after_partial_failure",
  "abandoned",
];

export function promotionStep(run: PromotionRunResponse): PromotionStep {
  switch (run.status) {
    case "draft":
    case "drift_checking":
    case "blocked":
      return "drift";
    case "ready":
      return (run.items ?? []).some((item) => item.target_migration_id) ? "apply" : "import";
    case "applying":
      return "apply";
    default:
      return "outcome";
  }
}

/** How many of the run's items are in each item state, in the order the wizard shows them. */
export function promotionItemCounts(
  run: PromotionRunResponse
): { status: "pending" | "applying" | "applied" | "failed"; count: number }[] {
  const found: Record<"pending" | "applying" | "applied" | "failed", number> = {
    pending: 0,
    applying: 0,
    applied: 0,
    failed: 0,
  };
  for (const item of run.items ?? []) found[item.status] += 1;
  return (Object.keys(found) as (keyof typeof found)[]).map((status) => ({
    status,
    count: found[status],
  }));
}
