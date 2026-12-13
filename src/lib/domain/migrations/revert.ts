import type {
  GovernancePolicyResponse,
  MigrationResponse,
  RewindPlanResponse,
  RollbackSimulationResponse,
} from "#lib/api/index.ts";
import { m } from "#paraglide/messages.js";

// Revert (Phase 6 task 71, D29): which paths the policy offers, which rows can be a target, and
// the words for a plan's reversibility and a simulation's data-loss estimate. The page and the
// dialog render from these, so the policy and the server's answers are read in exactly one place.

/** A revert reason, trimmed: 10 to 2000 characters (D29). */
export const REVERT_REASON_MIN = 10;
export const REVERT_REASON_MAX = 2000;

/** Whether the trimmed reason can be sent. */
export function reasonValid(reason: string): boolean {
  const trimmed = reason.trim();
  return trimmed.length >= REVERT_REASON_MIN && trimmed.length <= REVERT_REASON_MAX;
}

/** Which revert paths the effective policy offers (D29). */
export interface RevertPaths {
  rollbackTo: boolean;
  rewind: boolean;
}

/**
 * Only a field that is true opens its path: an unset or false field hides it, and the page says
 * the policy keeps it off. A missing policy hides both.
 */
export function revertPaths(
  policy:
    Pick<GovernancePolicyResponse, "rollback_to_allowed" | "rewind_allowed"> | null | undefined
): RevertPaths {
  return {
    rollbackTo: policy?.rollback_to_allowed === true,
    rewind: policy?.rewind_allowed === true,
  };
}

/**
 * The target picker's rows: applied rows of the active branch, in timeline order (D29). A row
 * already rolled back is history, not a target; another branch's rows are never offered.
 */
export function revertTargets(
  rows: readonly MigrationResponse[],
  activeSeriesId: string | null
): MigrationResponse[] {
  if (!activeSeriesId) return [];
  return rows.filter(
    (row) =>
      row.series_id === activeSeriesId &&
      row.execution_status === "applied" &&
      row.rolled_back_at == null
  );
}

/**
 * The word for a rewind plan's reversibility (D29). Typed over the generated enum, so a value the
 * backend adds fails `pnpm check` until it is placed here (A6).
 */
export function reversibilityLabel(reversibility: RewindPlanResponse["reversibility"]): string {
  switch (reversibility) {
    case "reversible":
      return m.revert_reversibility_reversible();
    case "snapshot_required":
      return m.revert_reversibility_snapshot_required();
    case "noop":
      return m.revert_reversibility_noop();
  }
  // The switch is exhaustive over the generated enum: a value the backend adds fails
  // `pnpm check` here until it is placed above (A6).
  const exhaustive: never = reversibility;
  return exhaustive;
}

/** The word for a simulation's data-loss risk: `lossy` when any hop needs a snapshot (D29). */
export function dataLossRiskLabel(
  risk: RollbackSimulationResponse["data_loss_estimate"]["risk"]
): string {
  switch (risk) {
    case "none":
      return m.revert_data_loss_none();
    case "lossy":
      return m.revert_data_loss_lossy();
  }
  // The switch is exhaustive over the generated enum: a value the backend adds fails
  // `pnpm check` here until it is placed above (A6).
  const exhaustive: never = risk;
  return exhaustive;
}
