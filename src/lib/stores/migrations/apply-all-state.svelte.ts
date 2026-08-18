import type {
  ApiFailure,
  ApiResult,
  ApplyAllMigrationsRequest,
  MigrationApplyLeaseState,
  MigrationApprovalPolicyRiskLevel,
  MigrationResponse,
} from "$lib/api/types";
import type {
  ApplyBlockerBranch,
  ApplyResubmitField,
} from "./apply-blocker-panel-branches";
import { selectApplyBlockerBranch } from "./apply-blocker-panel-branches";
import type { MigrationRecoveryKey } from "./failure-recovery";
import type { MigrationIdempotentSubmitGuard } from "./idempotency.svelte";
import { createMigrationIdempotentSubmitGuard } from "./idempotency.svelte";

/**
 * Apply-all review modal state module (surface map § 4.3 apply-all row,
 * § 4.7.2 batch inputs).
 *
 * The API doc's apply-all body (`force_apply`, `force_reason`, `confirmed`,
 * `confirm_token`, `backup_id`, `idempotency_key`) is batch-level, never
 * per-row. This module keeps the input flat to match: one confirm, one backup
 * pick, one force toggle for the whole submit — no per-row form fields.
 *
 * `BATCH_GOVERNANCE_INPUT_REQUIRED` from the backend is treated the § 4.7.2
 * way: reveal the batch inputs a batch analysis says might apply, and let the
 * user pick. Never partition inputs per row.
 */

export interface ApplyAllInput {
  confirmed: boolean;
  confirmToken: string;
  backupId: string | null;
  forceApply: boolean;
  forceReason: string;
}

export const EMPTY_APPLY_ALL_INPUT: ApplyAllInput = Object.freeze({
  confirmed: false,
  confirmToken: "",
  backupId: null,
  forceApply: false,
  forceReason: "",
});

/** Which batch-level input sections the modal renders. */
export type ApplyAllRevealed = "confirmation" | "backup" | "force";

export type ApplyAllPhase =
  | { kind: "idle" }
  | { kind: "submitting" }
  | { kind: "blocked"; branch: ApplyBlockerBranch; failure: ApiFailure }
  | { kind: "success"; applied: MigrationResponse[] }
  | { kind: "error"; failureType: MigrationRecoveryKey; failure: ApiFailure };

export interface ApplyAllSnapshot {
  phase: ApplyAllPhase;
  input: ApplyAllInput;
  /** Sections that the review list has revealed pre-emptively or via a blocker. */
  revealed: ReadonlySet<ApplyAllRevealed>;
  /** Fields the current blocker asks the modal to pre-fill; empty when idle/success. */
  requiredFields: ReadonlySet<ApplyResubmitField>;
  applyLeaseState: MigrationApplyLeaseState | null;
}

export type ApplyAllFetcher = (
  connectionId: string,
  body: ApplyAllMigrationsRequest,
  signal: AbortSignal
) => Promise<ApiResult<MigrationResponse[]>>;

export type ClassifyFailure = (failure: ApiFailure) => MigrationRecoveryKey | "not_found";

export interface ApplyAllOptions {
  connectionId: string;
  /** Batch to apply, in execution order — the modal renders them read-only. */
  migrations: MigrationResponse[];
  fetch: ApplyAllFetcher;
  classifyFailure: ClassifyFailure;
  /**
   * Risk levels the effective governance policy requires a backup for. When
   * any row's `risk_level` matches, the backup picker is revealed pre-emptively.
   * The two risk enums (MigrationRiskLevel vs MigrationApprovalPolicyRiskLevel)
   * intentionally overlap by string value — the check is name-based and the
   * backend remains authoritative via `BACKUP_REQUIRED`.
   */
  backupRequiredRiskLevels?: readonly (MigrationApprovalPolicyRiskLevel | string)[];
  /** True when the viewer's role appears in the effective policy `force_apply_allowed_roles`. */
  forceApplyAllowedForViewer?: boolean;
  viewerIsAdmin?: boolean;
  applyLeaseState?: MigrationApplyLeaseState | null;
  guard?: MigrationIdempotentSubmitGuard;
  onSuccess?: (applied: MigrationResponse[]) => void;
  onError?: (err: unknown) => void;
}

export interface ApplyAllState {
  readonly snapshot: ApplyAllSnapshot;
  readonly canSubmit: boolean;
  setInput(patch: Partial<ApplyAllInput>): void;
  submit(): Promise<void>;
  cancel(): void;
  setApplyLeaseState(state: MigrationApplyLeaseState | null): void;
  dispose(): void;
}

const EMPTY_REQUIRED: ReadonlySet<ApplyResubmitField> = new Set();

/**
 * Build the wire payload from user input. Same rules as the single-migration
 * `buildApplyRequest`: send only fields the user filled so force-apply audit
 * rows don't carry noise on batches that never touched force.
 */
export function buildApplyAllRequest(
  input: ApplyAllInput,
  idempotencyKey: string
): ApplyAllMigrationsRequest {
  const body: ApplyAllMigrationsRequest = { idempotency_key: idempotencyKey };
  if (input.confirmed) body.confirmed = true;
  if (input.confirmToken.trim()) body.confirm_token = input.confirmToken.trim();
  if (input.backupId) body.backup_id = input.backupId;
  if (input.forceApply) {
    body.force_apply = true;
    if (input.forceReason.trim()) body.force_reason = input.forceReason.trim();
  }
  return body;
}

/**
 * Decide which batch sections to reveal from the review list alone, before
 * any submit round-trip. Matches § 4.7.2:
 * - Confirmation: any row has `requires_confirmation`.
 * - Backup: any row's `risk_level` is in the effective policy's
 *   `backup_required_risk_levels`.
 * - Force: the viewer's role is allowed to force-apply per effective policy.
 *
 * A first submit that comes back BATCH_GOVERNANCE_INPUT_REQUIRED does not add
 * more sections here — that response reveals whatever the backend flagged in
 * addition, handled by `revealFromBlocker`.
 */
export function initialRevealed(
  migrations: readonly MigrationResponse[],
  backupRequiredRiskLevels: readonly (string | null | undefined)[],
  forceApplyAllowedForViewer: boolean
): ReadonlySet<ApplyAllRevealed> {
  const sections: ApplyAllRevealed[] = [];
  const backupRisks: string[] = [];
  for (const r of backupRequiredRiskLevels) {
    if (typeof r === "string" && r.length > 0) backupRisks.push(r);
  }
  let confirmationAdded = false;
  let backupAdded = false;
  for (const row of migrations) {
    if (!confirmationAdded && row.requires_confirmation) {
      sections.push("confirmation");
      confirmationAdded = true;
    }
    if (!backupAdded && row.risk_level && backupRisks.includes(row.risk_level)) {
      sections.push("backup");
      backupAdded = true;
    }
  }
  if (forceApplyAllowedForViewer) sections.push("force");
  return toReadonlySet(sections);
}

function revealFromBlocker(
  branch: ApplyBlockerBranch | null,
  base: ReadonlySet<ApplyAllRevealed>
): ReadonlySet<ApplyAllRevealed> {
  if (!branch) return base;
  const extra: ApplyAllRevealed | null =
    branch.id === "confirmation_required" || branch.id === "migration_safety_checks_required"
      ? "confirmation"
      : branch.id === "backup_required"
        ? "backup"
        : branch.id === "projected_chain_validation_failed"
          ? "force"
          : null;
  if (!extra || base.has(extra)) return base;
  const merged: ApplyAllRevealed[] = [];
  for (const s of base) merged.push(s);
  merged.push(extra);
  return toReadonlySet(merged);
}

function toReadonlySet<T>(items: readonly T[]): ReadonlySet<T> {
  const set: ReadonlySet<T> = new Set(items);
  return set;
}

function inputSatisfies(
  required: ReadonlySet<ApplyResubmitField>,
  input: ApplyAllInput
): boolean {
  for (const field of required) {
    switch (field) {
      case "confirmed":
        if (!input.confirmed) return false;
        break;
      case "confirm_token":
        if (input.confirmToken.trim().length === 0) return false;
        break;
      case "backup_id":
        if (!input.backupId) return false;
        break;
      case "force_apply":
        if (!input.forceApply) return false;
        break;
      case "force_reason":
        if (input.forceReason.trim().length === 0) return false;
        break;
    }
  }
  return true;
}

export function createApplyAllState(options: ApplyAllOptions): ApplyAllState {
  const guard = options.guard ?? createMigrationIdempotentSubmitGuard();
  const viewerIsAdmin = options.viewerIsAdmin ?? false;
  const backupRisks = options.backupRequiredRiskLevels ?? [];
  const forceAllowedForViewer = options.forceApplyAllowedForViewer ?? false;

  const baseRevealed = initialRevealed(options.migrations, backupRisks, forceAllowedForViewer);
  const initialLease = options.applyLeaseState ?? null;

  let snapshot = $state<ApplyAllSnapshot>({
    phase: { kind: "idle" },
    input: { ...EMPTY_APPLY_ALL_INPUT },
    revealed: baseRevealed,
    requiredFields: EMPTY_REQUIRED,
    applyLeaseState: initialLease,
  });

  let inFlight = false;
  let controller: AbortController | null = null;
  let disposed = false;

  function setInput(patch: Partial<ApplyAllInput>): void {
    if (disposed) return;
    snapshot = { ...snapshot, input: { ...snapshot.input, ...patch } };
  }

  function setApplyLeaseState(state: MigrationApplyLeaseState | null): void {
    if (disposed) return;
    snapshot = { ...snapshot, applyLeaseState: state };
  }

  async function submit(): Promise<void> {
    if (disposed || inFlight) return;
    const phase = snapshot.phase;
    if (phase.kind === "success" || phase.kind === "error") return;
    if (phase.kind === "blocked" && phase.branch.resubmitFields.length === 0) return;
    if (!inputSatisfies(snapshot.requiredFields, snapshot.input)) return;
    if (options.migrations.length === 0) return;

    inFlight = true;
    controller?.abort();
    const localController = new AbortController();
    controller = localController;
    const key = guard.keyForAttempt();
    snapshot = { ...snapshot, phase: { kind: "submitting" } };

    try {
      const result = await options.fetch(
        options.connectionId,
        buildApplyAllRequest(snapshot.input, key),
        localController.signal
      );
      if (disposed || localController.signal.aborted) return;
      if (result.ok) {
        guard.clear();
        snapshot = { ...snapshot, phase: { kind: "success", applied: result.data } };
        options.onSuccess?.(result.data);
        return;
      }
      handleFailure(result);
    } catch (err) {
      if (localController.signal.aborted) return;
      if (disposed) return;
      snapshot = {
        ...snapshot,
        phase: {
          kind: "error",
          failureType: "unknown",
          failure: transportFailure(err),
        },
      };
      options.onError?.(err);
    } finally {
      inFlight = false;
    }
  }

  function handleFailure(failure: ApiFailure): void {
    const classified = options.classifyFailure(failure);
    if (classified === "not_found") {
      snapshot = {
        ...snapshot,
        phase: { kind: "error", failureType: "connection_not_found", failure },
      };
      return;
    }
    // BATCH_GOVERNANCE_INPUT_REQUIRED lives outside the single-migration
    // apply-blocker set — the § 4.7.2 rule is "reveal the batch inputs and
    // re-enable submit", not "collect per-row inputs". We land it on a synthetic
    // branch with no required fields; the batch inputs the review list already
    // revealed carry the user's choice on retry.
    if (classified === "batch_governance_input_required") {
      const batchBranch: ApplyBlockerBranch = {
        id: "generic",
        failureType: "batch_governance_input_required",
        descriptor: {
          surface: "Apply-all review modal",
          uiElement: "Batch review inputs",
          hint: "Fill in the batch inputs the review list shows.",
        },
        submitBlocked: false,
        resubmitFields: [],
        pollsApplyStatus: false,
        offersGovernanceDeepLink: false,
        detail: {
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
          requestId: failure.error.request_id ?? null,
          raw: {},
        },
      };
      snapshot = {
        ...snapshot,
        phase: { kind: "blocked", branch: batchBranch, failure },
        revealed: baseRevealed,
        requiredFields: EMPTY_REQUIRED,
      };
      return;
    }

    const branch = selectApplyBlockerBranch({
      failureType: classified,
      failure,
      applyLeaseState: snapshot.applyLeaseState,
      viewerIsAdmin,
    });
    snapshot = {
      ...snapshot,
      phase: { kind: "blocked", branch, failure },
      revealed: revealFromBlocker(branch, baseRevealed),
      requiredFields: toReadonlySet(branch.resubmitFields),
    };
  }

  function cancel(): void {
    if (disposed) return;
    controller?.abort();
    controller = null;
    guard.clear();
    snapshot = {
      ...snapshot,
      input: { ...EMPTY_APPLY_ALL_INPUT },
      phase: { kind: "idle" },
      revealed: baseRevealed,
      requiredFields: EMPTY_REQUIRED,
    };
  }

  function dispose(): void {
    if (disposed) return;
    disposed = true;
    controller?.abort();
    controller = null;
  }

  return {
    get snapshot() {
      return snapshot;
    },
    get canSubmit() {
      if (inFlight) return false;
      if (options.migrations.length === 0) return false;
      const phase = snapshot.phase;
      if (phase.kind === "submitting" || phase.kind === "success" || phase.kind === "error") {
        return false;
      }
      if (phase.kind === "blocked") {
        if (phase.branch.resubmitFields.length === 0) {
          // Informational blocker (lock, safety, generic) OR the batch-governance
          // reveal branch. The reveal branch is submittable as-is because § 4.7.2
          // treats it as "reveal inputs, then submit"; the informational ones are
          // not (submitBlocked=true) and stay disabled until the branch clears.
          return !phase.branch.submitBlocked;
        }
        return inputSatisfies(snapshot.requiredFields, snapshot.input);
      }
      return true;
    },
    setInput,
    submit,
    cancel,
    setApplyLeaseState,
    dispose,
  };
}

function transportFailure(err: unknown): ApiFailure {
  return {
    ok: false,
    error: {
      error: "transport_error",
      detail: err instanceof Error ? err.message : "Network error",
      status: 0,
    },
    meta: { status: 0, headers: new Headers(), contentType: "" },
  };
}
