import type { ApiFailure, ApiResult, MigrationPromotionApplyRequest } from "#lib/api/types.ts";
import type { ApplyBlockerBranch, ApplyResubmitField } from "./apply-blocker-panel-branches";
import { selectApplyBlockerBranch } from "./apply-blocker-panel-branches";
import type { MigrationRecoveryKey } from "./failure-recovery";
import type { MigrationIdempotentSubmitGuard } from "./idempotency.svelte";
import { createMigrationIdempotentSubmitGuard } from "./idempotency.svelte";

/**
 * Payload fields the user has entered in the promotion apply confirmation
 * modal for the next submit. Mirrors `ApplyConfirmationInput` from
 * `apply-confirmation-state.svelte.ts` — the wire fields on
 * `MigrationPromotionApplyRequest` (`confirmed`, `confirm_token`, `backup_id`,
 * `force_apply`, `force_reason`) share the same names and semantics as the
 * single-migration apply request, so the shape is duplicated rather than
 * shared to keep this module free of any single-migration concept (lease
 * state, parent migrations, apply windows) that doesn't apply to promotion runs.
 */
export interface PromotionApplyConfirmationInput {
  confirmed: boolean;
  confirmToken: string;
  backupId: string | null;
  forceApply: boolean;
  forceReason: string;
}

export const EMPTY_PROMOTION_APPLY_INPUT: PromotionApplyConfirmationInput = Object.freeze({
  confirmed: true, // preserves the previous unconditional `{ confirmed: true }` default
  confirmToken: "",
  backupId: null,
  forceApply: false,
  forceReason: "",
});

export type PromotionApplyResubmitFieldSet = ReadonlySet<ApplyResubmitField>;

export type PromotionApplyConfirmationPhase =
  | { kind: "idle" }
  | { kind: "submitting" }
  | { kind: "blocked"; branch: ApplyBlockerBranch; failure: ApiFailure }
  /** `promotion_drift_stale` has no resubmit fields — the caller re-runs drift-check instead. */
  | { kind: "drift_stale"; failure: ApiFailure }
  | { kind: "success" }
  | { kind: "error"; failureType: MigrationRecoveryKey; failure: ApiFailure };

export interface PromotionApplyConfirmationSnapshot {
  phase: PromotionApplyConfirmationPhase;
  input: PromotionApplyConfirmationInput;
  requiredFields: PromotionApplyResubmitFieldSet;
}

export type PromotionApplyFetcher = (
  body: MigrationPromotionApplyRequest
) => Promise<ApiResult<unknown>>;

export type PromotionClassifyFailure = (failure: ApiFailure) => MigrationRecoveryKey | "not_found";

export interface PromotionApplyConfirmationOptions {
  fetch: PromotionApplyFetcher;
  classifyFailure: PromotionClassifyFailure;
  /** Target environment flags, known ahead of the first submit — drive the pre-emptive branch. */
  environmentRequiresApproval?: boolean;
  environmentRequiresBackup?: boolean;
  viewerIsAdmin?: boolean;
  guard?: MigrationIdempotentSubmitGuard;
  onSuccess?: () => void;
  onError?: (err: unknown) => void;
}

export interface PromotionApplyConfirmationState {
  readonly snapshot: PromotionApplyConfirmationSnapshot;
  readonly canSubmit: boolean;
  setInput(patch: Partial<PromotionApplyConfirmationInput>): void;
  submit(): Promise<void>;
  cancel(): void;
  dispose(): void;
}

const EMPTY_REQUIRED: PromotionApplyResubmitFieldSet = new Set();

function requiredFieldsFor(branch: ApplyBlockerBranch | null): PromotionApplyResubmitFieldSet {
  if (!branch || branch.resubmitFields.length === 0) return EMPTY_REQUIRED;
  return new Set(branch.resubmitFields);
}

function inputSatisfies(
  required: PromotionApplyResubmitFieldSet,
  input: PromotionApplyConfirmationInput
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

/**
 * Build the `POST /promotion-runs/{id}/apply` body from user input. Only
 * fields the user has actually filled are sent — same rationale as
 * `buildApplyRequest`: a stray `force_apply: false` is harmless but
 * `force_reason: ""` alongside it is audit-log noise.
 */
export function buildPromotionApplyRequest(
  input: PromotionApplyConfirmationInput,
  idempotencyKey: string
): MigrationPromotionApplyRequest {
  const body: MigrationPromotionApplyRequest = { idempotency_key: idempotencyKey };
  if (input.confirmed) body.confirmed = true;
  if (input.confirmToken.trim()) body.confirm_token = input.confirmToken.trim();
  if (input.backupId) body.backup_id = input.backupId;
  if (input.forceApply) {
    body.force_apply = true;
    if (input.forceReason.trim()) body.force_reason = input.forceReason.trim();
  }
  return body;
}

function deriveInitialBranch(
  environmentRequiresBackup: boolean,
  environmentRequiresApproval: boolean,
  viewerIsAdmin: boolean
): ApplyBlockerBranch | null {
  if (environmentRequiresBackup) {
    return selectApplyBlockerBranch({
      failureType: "backup_required",
      environmentRequiresBackup,
      environmentRequiresApproval,
      viewerIsAdmin,
    });
  }
  return null;
}

/**
 * State module for `MigrationPromotionApplyConfirmationModal` — the
 * promotion-run analog of `apply-confirmation-state.svelte.ts`. Reuses the
 * same `ApplyBlockerBranch` classification (`selectApplyBlockerBranch`,
 * `ApplyResubmitField`) so `MigrationApplyBlockerPanel` renders promotion
 * governance blocks identically to single-migration ones, without pulling in
 * any single-migration-only concept (apply lease, parent migration, apply
 * window) that a promotion run doesn't have.
 *
 * `promotion_drift_stale` is deliberately not run through the blocker-branch
 * classifier: it has no resubmit field (the fix is re-running drift-check,
 * not filling in a form field), so it gets its own phase and the modal shows
 * a distinct "re-run drift check" affordance instead of the generic form.
 */
export function createPromotionApplyConfirmationState(
  options: PromotionApplyConfirmationOptions
): PromotionApplyConfirmationState {
  const guard = options.guard ?? createMigrationIdempotentSubmitGuard();
  const viewerIsAdmin = options.viewerIsAdmin ?? false;
  const environmentRequiresBackup = options.environmentRequiresBackup ?? false;
  const environmentRequiresApproval = options.environmentRequiresApproval ?? false;

  const initialBranch = deriveInitialBranch(
    environmentRequiresBackup,
    environmentRequiresApproval,
    viewerIsAdmin
  );

  let snapshot = $state<PromotionApplyConfirmationSnapshot>({
    phase: initialBranch
      ? { kind: "blocked", branch: initialBranch, failure: SYNTHETIC_FAILURE }
      : { kind: "idle" },
    input: { ...EMPTY_PROMOTION_APPLY_INPUT },
    requiredFields: requiredFieldsFor(initialBranch),
  });

  let inFlight = false;
  let disposed = false;

  function setInput(patch: Partial<PromotionApplyConfirmationInput>): void {
    if (disposed) return;
    snapshot = { ...snapshot, input: { ...snapshot.input, ...patch } };
  }

  async function submit(): Promise<void> {
    if (disposed || inFlight) return;
    const phase = snapshot.phase;
    if (phase.kind === "success" || phase.kind === "error") return;
    if (phase.kind === "blocked" && phase.branch.resubmitFields.length === 0) return;
    if (!inputSatisfies(snapshot.requiredFields, snapshot.input)) return;

    inFlight = true;
    const key = guard.keyForAttempt();
    snapshot = { ...snapshot, phase: { kind: "submitting" } };

    try {
      const result = await options.fetch(buildPromotionApplyRequest(snapshot.input, key));
      if (disposed) return;
      if (result.ok) {
        guard.clear();
        snapshot = { ...snapshot, phase: { kind: "success" } };
        options.onSuccess?.();
        return;
      }
      handleFailure(result);
    } catch (err) {
      if (disposed) return;
      snapshot = {
        ...snapshot,
        phase: { kind: "error", failureType: "unknown", failure: transportFailure(err) },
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
    if (classified === "promotion_drift_stale") {
      snapshot = {
        ...snapshot,
        phase: { kind: "drift_stale", failure },
        requiredFields: EMPTY_REQUIRED,
      };
      return;
    }
    const branch = selectApplyBlockerBranch({
      failureType: classified,
      failure,
      environmentRequiresBackup,
      environmentRequiresApproval,
      viewerIsAdmin,
    });
    snapshot = {
      ...snapshot,
      phase: { kind: "blocked", branch, failure },
      requiredFields: requiredFieldsFor(branch),
    };
  }

  function cancel(): void {
    if (disposed) return;
    guard.clear();
    const branch = deriveInitialBranch(
      environmentRequiresBackup,
      environmentRequiresApproval,
      viewerIsAdmin
    );
    snapshot = {
      input: { ...EMPTY_PROMOTION_APPLY_INPUT },
      phase: branch ? { kind: "blocked", branch, failure: SYNTHETIC_FAILURE } : { kind: "idle" },
      requiredFields: requiredFieldsFor(branch),
    };
  }

  function dispose(): void {
    if (disposed) return;
    disposed = true;
  }

  return {
    get snapshot() {
      return snapshot;
    },
    get canSubmit() {
      if (inFlight) return false;
      const phase = snapshot.phase;
      if (phase.kind === "submitting" || phase.kind === "success" || phase.kind === "error") {
        return false;
      }
      if (phase.kind === "drift_stale") return false;
      if (phase.kind === "blocked") {
        if (phase.branch.resubmitFields.length === 0) return false;
        return inputSatisfies(snapshot.requiredFields, snapshot.input);
      }
      return true;
    },
    setInput,
    submit,
    cancel,
    dispose,
  };
}

const SYNTHETIC_FAILURE: ApiFailure = {
  ok: false,
  error: { error: "pre_submit_blocker", detail: null, status: 0 },
  meta: { status: 0, headers: new Headers(), contentType: "" },
};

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
