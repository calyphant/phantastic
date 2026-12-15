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

/**
 * Every code a rollback can be refused with (2026-12-13): the record's own
 * `rollback_blocker`, plus `ROLLBACK_BLOCKED_BY_BASELINE`, which never appears on the record —
 * it only ever appears in a rollback-to refusal's `detail.blockers`, when a later baseline
 * freezes the chain.
 */
export type RollbackBlockerCode =
  NonNullable<MigrationResponse["rollback_blocker"]> | "ROLLBACK_BLOCKED_BY_BASELINE";

/** The blocker, worded for the user — never the raw code alone (C1, A8). */
export function rollbackBlockerLabel(code: RollbackBlockerCode): string {
  switch (code) {
    case "BASELINE_ROLLBACK_FORBIDDEN":
      return m.revert_blocker_baseline_forbidden();
    case "ROLLBACK_BLOCKED_BY_BASELINE":
      return m.revert_blocker_blocked_by_baseline();
    case "DRIFT_CAPTURE_ROLLBACK_BARRIER":
      return m.revert_blocker_drift_capture();
    case "DOWN_SQL_MISSING":
      return m.revert_blocker_down_sql_missing();
    case "RESTORE_RECORD":
      return m.revert_blocker_restore_record();
    case "INVALID_MIGRATION_SQL":
      return m.revert_blocker_invalid_sql();
  }
  // The switch is exhaustive over the closed code set; this is unreachable, not a fallback.
  const _exhaustive: never = code;
  return _exhaustive;
}

/** The record's own reversibility, worded — `null` when the server sent none. */
export function migrationReversibilityLabel(
  reversibility: MigrationResponse["reversibility"]
): string | null {
  switch (reversibility) {
    case "reversible":
      return m.revert_reversibility_reversible();
    case "snapshot_required":
      return m.revert_reversibility_snapshot_required();
    case "irreversible":
      return m.revert_reversibility_irreversible();
    case undefined:
      return null;
  }
}

/** Whether the record itself allows a rollback (C1: the backend decides). */
export function migrationRollbackAllowed(row: Pick<MigrationResponse, "reversibility">): boolean {
  return row.reversibility === undefined || row.reversibility === "reversible";
}

/** The reason a record refuses a rollback, in words — `null` when it does not refuse. */
export function migrationRollbackBlocker(
  row: Pick<MigrationResponse, "reversibility" | "rollback_blocker">
): string | null {
  if (row.rollback_blocker) return rollbackBlockerLabel(row.rollback_blocker);
  if (row.reversibility === "snapshot_required") return m.revert_reversibility_snapshot_required();
  if (row.reversibility === "irreversible") return m.revert_reversibility_irreversible();
  return null;
}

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
