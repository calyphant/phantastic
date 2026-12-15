import type { MigrationResponse } from "#lib/api/index.ts";
import type { Access } from "#lib/domain/access/can.ts";
import { m } from "#paraglide/messages.js";
import { migrationRollbackAllowed, migrationRollbackBlocker } from "./revert.ts";

// What a row offers (Phase 6 D6), read from the row and nothing else: `execution_status` decides
// the actions, the governance fields decide whether Apply can go now. Every reason that holds is
// listed, not the first, so the person sees all they must do. Governance reasons appear only when
// their field is present (guide rule 4). The backend still refuses what this allows by mistake (C7).

export type RowActionId = "apply" | "retry" | "resolve" | "split" | "delete" | "rollback";

export type BlockerCode =
  "access" | "lease" | "conflict" | "predecessors" | "approval" | "window" | "backup" | "rollback";

export interface RowBlocker {
  code: BlockerCode;
  label: string;
  /**
   * `false` for a gate the apply flow itself can satisfy (a backup, D12): the action stays enabled
   * and the panel shows the step. Everything else disables the action.
   */
  blocking: boolean;
}

export interface RowAction {
  id: RowActionId;
  enabled: boolean;
  reasons: RowBlocker[];
}

/** The connection's apply lease as the console knows it (D8). */
export interface LeaseView {
  applying: boolean;
  migrationVersion?: string | null;
  startedAt?: string | null;
}

export interface RowContext {
  /** `can("migration.apply", ...)`: apply and retry. */
  apply: Access;
  /** `can("migration.create", ...)`: delete. */
  create: Access;
  /** `can("migration.revert", ...)`: rollback. */
  revert: Access;
  lease: LeaseView;
  /** The detail page, which has the parsed `statements` that Split needs (D17). */
  detail?: boolean;
  /** Formats a time for a reason, in the person's locale and zone. */
  formatTime: (iso: string) => string;
}

type Row = Pick<
  MigrationResponse,
  | "execution_status"
  | "has_conflict"
  | "pending_predecessor_count"
  | "approval_status"
  | "apply_window_status"
  | "backup_requirement"
  | "down_sql"
  | "is_baseline"
  | "rolled_back_at"
  | "is_archived_series"
  | "statements"
  | "reversibility"
  | "rollback_blocker"
>;

const OPEN_APPROVAL = new Set([null, undefined, "not_required", "approved"]);
const BACKUP_NEEDED = new Set(["missing", "stale", "invalid"]);

function accessBlocker(access: Access): RowBlocker | null {
  if (access.allowed) return null;
  return { code: "access", label: access.blocker.label, blocking: true };
}

/** Every reason Apply cannot go now, in the order the person deals with them. */
export function applyBlockers(row: Row, ctx: RowContext): RowBlocker[] {
  const reasons: RowBlocker[] = [];
  const access = accessBlocker(ctx.apply);
  if (access) reasons.push(access);
  if (ctx.lease.applying) {
    reasons.push({
      code: "lease",
      blocking: true,
      label:
        ctx.lease.migrationVersion && ctx.lease.startedAt
          ? m.migration_blocker_lease_named({
              version: ctx.lease.migrationVersion,
              time: ctx.formatTime(ctx.lease.startedAt),
            })
          : m.migration_blocker_lease(),
    });
  }
  if (row.has_conflict) {
    reasons.push({ code: "conflict", label: m.migration_blocker_conflict(), blocking: true });
  }
  const before = row.pending_predecessor_count ?? 0;
  if (before > 0) {
    reasons.push({
      code: "predecessors",
      label: m.migration_blocker_predecessors({ count: before }),
      blocking: true,
    });
  }
  if (!OPEN_APPROVAL.has(row.approval_status)) {
    reasons.push({
      code: "approval",
      label: m.migration_blocker_approval({ status: approvalWord(row.approval_status) }),
      blocking: true,
    });
  }
  const window = row.apply_window_status;
  if (window?.status === "blocked") {
    const next = window.next_window?.next_start_at;
    reasons.push({
      code: "window",
      blocking: true,
      label: next
        ? m.migration_blocker_window_next({ time: ctx.formatTime(next) })
        : m.migration_blocker_window(),
    });
  }
  const backup = row.backup_requirement;
  if (backup && BACKUP_NEEDED.has(backup.status)) {
    reasons.push({
      code: "backup",
      blocking: false,
      label:
        backup.status === "stale"
          ? m.migration_blocker_backup_stale()
          : backup.status === "invalid"
            ? m.migration_blocker_backup_invalid()
            : m.migration_blocker_backup_missing(),
    });
  }
  return reasons;
}

function approvalWord(status: Row["approval_status"]): string {
  switch (status) {
    case "missing":
      return m.migration_approval_missing();
    case "pending":
      return m.migration_approval_pending();
    case "rejected":
      return m.migration_approval_rejected();
    case "cancelled":
      return m.migration_approval_cancelled();
    case "expired":
      return m.migration_approval_expired();
    default:
      return status ?? "";
  }
}

const action = (id: RowActionId, reasons: RowBlocker[]): RowAction => ({
  id,
  enabled: reasons.every((reason) => !reason.blocking),
  reasons,
});

/** The row's actions, each with `enabled` and every reason that holds; hidden ones are left out. */
export function rowActions(row: Row, ctx: RowContext): RowAction[] {
  const visible = (access: Access) => access.allowed || access.presentation !== "hidden";
  const out: RowAction[] = [];
  // Rows of an archived, merged or abandoned branch, and rolled-back history, cannot be deleted:
  // the server answers 400 ROLLED_BACK_HISTORY_IMMUTABLE for the latter.
  const deletable = !row.is_archived_series && !row.rolled_back_at;
  const deleteAction = () => {
    const access = accessBlocker(ctx.create);
    return action("delete", access ? [access] : []);
  };

  switch (row.execution_status) {
    case "pending": {
      if (visible(ctx.apply)) out.push(action("apply", applyBlockers(row, ctx)));
      if (row.has_conflict && visible(ctx.create)) {
        const access = accessBlocker(ctx.create);
        out.push(action("resolve", access ? [access] : []));
      }
      if (ctx.detail && row.statements != null && visible(ctx.create)) {
        const access = accessBlocker(ctx.create);
        out.push(action("split", access ? [access] : []));
      }
      if (deletable && visible(ctx.create)) out.push(deleteAction());
      break;
    }
    case "applied": {
      if (row.rolled_back_at || !visible(ctx.revert)) break;
      // The record's own reversibility decides (2026-12-13, C1): a reversible record rolls
      // back; anything else stays listed with the reason it refuses, so the person sees why
      // instead of the action vanishing. A record without the field keeps the old rule, which
      // hides the action when there is no down SQL or the row is a baseline.
      const legacy = row.down_sql != null && !row.is_baseline;
      if (row.reversibility === undefined ? legacy : migrationRollbackAllowed(row) && legacy) {
        const reasons: RowBlocker[] = [];
        const access = accessBlocker(ctx.revert);
        if (access) reasons.push(access);
        if (ctx.lease.applying) {
          reasons.push({ code: "lease", label: m.migration_blocker_lease(), blocking: true });
        }
        out.push(action("rollback", reasons));
      } else if (row.reversibility !== undefined) {
        const blocker = migrationRollbackBlocker(row);
        if (blocker) {
          const reasons: RowBlocker[] = [];
          const access = accessBlocker(ctx.revert);
          if (access) reasons.push(access);
          reasons.push({ code: "rollback", label: blocker, blocking: true });
          out.push(action("rollback", reasons));
        }
      }
      break;
    }
    case "failed": {
      // An apply runs in one transaction, so a failed migration left nothing applied: retry or
      // delete it, never roll it back (question 89).
      if (visible(ctx.apply)) out.push(action("retry", applyBlockers(row, ctx)));
      if (deletable && visible(ctx.create)) out.push(deleteAction());
      break;
    }
    // `skipped`, `superseded`, and a value this build does not know: nothing to do.
    default:
      break;
  }
  return out;
}
