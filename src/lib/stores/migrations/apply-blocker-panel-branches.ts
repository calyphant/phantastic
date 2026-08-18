import type {
  ApiFailure,
  MigrationApplyLeaseState,
  MigrationConflict,
} from "$lib/api/types";
import {
  migrationRecoveryFor,
  type MigrationRecoveryDescriptor,
  type MigrationRecoveryKey,
} from "./failure-recovery";

/**
 * Branch identifiers rendered by `MigrationApplyBlockerPanel` (§ 4.2.4).
 *
 * Named branches are the apply-blocker set in surface map § 4.2.4 plus the
 * approval-side blockers § 3 requires the apply blocker to render
 * (`expired_approval_request`) and the connection-scope route stops
 * (`connection_not_found`, `token_expired`). Anything else — including any
 * new `MigrationRecoveryKey` added later — falls through to `generic`.
 */
export type ApplyBlockerBranchId =
  | "apply_lock_contention"
  | "insufficient_privileges"
  | "unresolved_conflicts"
  | "pending_predecessors"
  | "parent_not_applied"
  | "outside_apply_window"
  | "confirmation_required"
  | "backup_required"
  | "projected_chain_validation_failed"
  | "migration_safety_checks_required"
  | "expired_approval_request"
  | "connection_not_found"
  | "token_expired"
  | "generic";

/**
 * Named apply-blocker branches in the order the panel evaluates them.
 *
 * The order is intentional: connection loss and auth expiry pre-empt the
 * apply-specific branches because they invalidate the whole surface. Everything
 * else is 1:1 with the classified failure type. The `generic` fallback is not
 * part of this list — the drift-guard tests assert every classified failure in
 * the apply-blocker set matches a named branch here before the fallback ever
 * runs.
 */
export const NAMED_APPLY_BLOCKER_BRANCHES: readonly ApplyBlockerBranchId[] = [
  "connection_not_found",
  "token_expired",
  "apply_lock_contention",
  "insufficient_privileges",
  "unresolved_conflicts",
  "pending_predecessors",
  "parent_not_applied",
  "outside_apply_window",
  "confirmation_required",
  "backup_required",
  "projected_chain_validation_failed",
  "migration_safety_checks_required",
  "expired_approval_request",
];

/**
 * The apply-blocker set from surface map § 4.2.4 "Renders errors" — the
 * failure types this panel MUST render a named branch for. Used by the
 * drift-guard test to keep this file honest against the surface map.
 */
export const APPLY_BLOCKER_FAILURE_TYPES: readonly MigrationRecoveryKey[] = [
  "apply_lock_contention",
  "unresolved_conflicts",
  "pending_predecessors",
  "parent_not_applied",
  "outside_apply_window",
  "confirmation_required",
  "backup_required",
  "projected_chain_validation_failed",
  "insufficient_privileges",
  "migration_safety_checks_required",
];

export interface ApplyBlockerContext {
  /** Classifier output from `MigrationsApi.classifyFailure`, or `"token_expired"` for auth-layer expiry caught earlier. */
  failureType: MigrationRecoveryKey;
  /** The raw failure — used for `detail.meta` extraction and to expose `request_id` in the generic branch. */
  failure?: ApiFailure | null;
  /** Live `applyStatus` snapshot; drives the lock banner when present (§ 4.2.4). */
  applyLeaseState?: MigrationApplyLeaseState | null;
  /** Migration's current `approval_status` from the list/detail response. */
  approvalStatus?: string | null;
  /** Migration flag: whether the backend already knows a confirmation token is required. */
  requiresConfirmation?: boolean;
  /** Migration flag: whether the backend allows a force override for this apply. */
  forceApplyAllowed?: boolean;
  /** Promotion-environment flag mirrored from § 4.2.4 (also used by the promotion apply modal). */
  environmentRequiresApproval?: boolean;
  /** Promotion-environment flag mirrored from § 4.2.4. */
  environmentRequiresBackup?: boolean;
  /** Whether the current viewer holds an admin role; drives the deep-link vs explanation branch for `outside_apply_window`. */
  viewerIsAdmin?: boolean;
}

/**
 * Fields the panel is expected to pre-fill on the resubmit payload for the
 * caller modal (§ 4.2.4 acceptance: "each remediation returns control to the
 * modal that opened it with the resubmit fields pre-filled"). The panel never
 * mints these values itself — it only names them so the caller wires the
 * remediation input to the right property on its next `ApplyMigrationRequest`.
 */
export type ApplyResubmitField =
  | "confirmed"
  | "confirm_token"
  | "backup_id"
  | "force_apply"
  | "force_reason";

export interface ApplyBlockerBranch {
  id: ApplyBlockerBranchId;
  failureType: MigrationRecoveryKey;
  descriptor: MigrationRecoveryDescriptor;
  /** True when the caller modal must keep submit disabled while this branch is showing. */
  submitBlocked: boolean;
  /** Payload fields the remediation asks the caller to pre-fill on the next submit. */
  resubmitFields: readonly ApplyResubmitField[];
  /** Whether the panel should poll `applyStatus` while this branch is rendered. */
  pollsApplyStatus: boolean;
  /** Whether the panel should deep-link an admin to governance settings. */
  offersGovernanceDeepLink: boolean;
  /** Optional structured detail lifted from the failure so branch templates can render it. */
  detail: ApplyBlockerBranchDetail;
}

export interface ApplyBlockerBranchDetail {
  message: string | null;
  missingPrivileges: string[];
  pendingPredecessorCount: number | null;
  parentMigrationId: string | null;
  nextApplyWindow: string | null;
  applyWindowTimezone: string | null;
  requiredSafetyChecks: string[];
  projectionFailures: string[];
  conflicts: MigrationConflict[];
  approvalRequestId: string | null;
  approvalExpiresAt: string | null;
  requestId: string | null;
  raw: Record<string, unknown>;
}

const EMPTY_DETAIL: ApplyBlockerBranchDetail = {
  message: null,
  missingPrivileges: [],
  pendingPredecessorCount: null,
  parentMigrationId: null,
  nextApplyWindow: null,
  applyWindowTimezone: null,
  requiredSafetyChecks: [],
  projectionFailures: [],
  conflicts: [],
  approvalRequestId: null,
  approvalExpiresAt: null,
  requestId: null,
  raw: {},
};

/**
 * Pick the branch a given classified failure should render.
 *
 * The apply-blocker set is 1:1 with `failureType`; the two pre-empting cases
 * (`connection_not_found`, `token_expired`) also come in through `failureType`.
 * `context.approvalStatus === "expired"` is folded into the
 * `expired_approval_request` branch so callers that hand us an approval-side
 * failure through the same panel still get a named branch. Anything the panel
 * does not know about ends on `generic` — never hidden, per § 4.2.4.
 */
export function selectApplyBlockerBranch(
  context: ApplyBlockerContext
): ApplyBlockerBranch {
  const detail = extractDetail(context.failure ?? null);
  const descriptor = migrationRecoveryFor(context.failureType);

  const branchId = classifyBranch(context);
  return {
    id: branchId,
    failureType: context.failureType,
    descriptor,
    submitBlocked: branchId !== "generic" || isTransportGeneric(context.failureType),
    resubmitFields: resubmitFieldsFor(branchId),
    pollsApplyStatus: branchId === "apply_lock_contention",
    offersGovernanceDeepLink:
      branchId === "outside_apply_window" && context.viewerIsAdmin === true,
    detail,
  };
}

function classifyBranch(context: ApplyBlockerContext): ApplyBlockerBranchId {
  if (context.failureType === "expired_approval_request") return "expired_approval_request";
  if (
    context.approvalStatus === "expired" &&
    !NAMED_APPLY_BLOCKER_BRANCHES.includes(context.failureType as ApplyBlockerBranchId)
  ) {
    return "expired_approval_request";
  }
  if (isNamed(context.failureType)) return context.failureType;
  return "generic";
}

function isNamed(
  failureType: MigrationRecoveryKey
): failureType is Exclude<ApplyBlockerBranchId, "generic"> & MigrationRecoveryKey {
  return NAMED_APPLY_BLOCKER_BRANCHES.includes(failureType as ApplyBlockerBranchId);
}

function isTransportGeneric(failureType: MigrationRecoveryKey): boolean {
  // `unknown` (network/transport) and `validation` still block the modal's
  // submit — the surface map says never assume a mutation failed silently.
  return failureType === "unknown" || failureType === "validation";
}

function resubmitFieldsFor(branch: ApplyBlockerBranchId): readonly ApplyResubmitField[] {
  switch (branch) {
    case "confirmation_required":
      return ["confirmed", "confirm_token"];
    case "backup_required":
      return ["backup_id"];
    case "projected_chain_validation_failed":
      return ["force_apply", "force_reason"];
    case "migration_safety_checks_required":
      return ["confirmed"];
    default:
      return [];
  }
}

function extractDetail(failure: ApiFailure | null): ApplyBlockerBranchDetail {
  if (!failure) return EMPTY_DETAIL;
  const rawDetail = failure.error.detail;
  const requestId = failure.error.request_id ?? null;

  if (!rawDetail || typeof rawDetail !== "object" || Array.isArray(rawDetail)) {
    return {
      ...EMPTY_DETAIL,
      message: typeof rawDetail === "string" ? rawDetail : null,
      requestId,
    };
  }

  const record = rawDetail as unknown as Record<string, unknown>;
  const meta = readObject(record.meta);
  const message = typeof record.message === "string" ? record.message : null;

  return {
    message,
    missingPrivileges: readStringArray(record.missing_privileges ?? meta.missing_privileges),
    pendingPredecessorCount: readNumber(
      record.pending_predecessor_count ?? meta.pending_predecessor_count
    ),
    parentMigrationId: readString(record.parent_migration_id ?? meta.parent_migration_id),
    nextApplyWindow: readString(meta.next_apply_window ?? record.next_apply_window),
    applyWindowTimezone: readString(meta.apply_window_timezone ?? record.apply_window_timezone),
    requiredSafetyChecks: readStringArray(
      meta.required_safety_checks ?? record.required_safety_checks
    ),
    projectionFailures: readStringArray(meta.projection_failures ?? record.projection_failures),
    conflicts: readConflicts(meta.conflicts ?? record.conflicts),
    approvalRequestId: readString(meta.approval_request_id ?? record.approval_request_id),
    approvalExpiresAt: readString(meta.approval_expires_at ?? record.approval_expires_at),
    requestId,
    raw: record,
  };
}

function readObject(value: unknown): Record<string, unknown> {
  if (value && typeof value === "object" && !Array.isArray(value)) {
    return value as Record<string, unknown>;
  }
  return {};
}

function readString(value: unknown): string | null {
  return typeof value === "string" && value.length > 0 ? value : null;
}

function readNumber(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

function readStringArray(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  const out: string[] = [];
  for (const item of value) {
    if (typeof item === "string" && item.length > 0) out.push(item);
  }
  return out;
}

function readConflicts(value: unknown): MigrationConflict[] {
  if (!Array.isArray(value)) return [];
  const out: MigrationConflict[] = [];
  for (const item of value) {
    if (!item || typeof item !== "object" || Array.isArray(item)) continue;
    const record = item as Record<string, unknown>;
    const migrationId = readString(record.migration_id);
    const migrationVersion = readString(record.migration_version);
    const migrationLabel = readString(record.migration_label);
    const code = readString(record.code);
    const severity = readString(record.severity);
    const message = readString(record.message);
    if (
      migrationId &&
      migrationVersion !== null &&
      migrationLabel !== null &&
      code !== null &&
      severity !== null &&
      message !== null
    ) {
      out.push({
        migration_id: migrationId,
        migration_version: migrationVersion,
        migration_label: migrationLabel,
        code,
        severity,
        message,
      });
    }
  }
  return out;
}
