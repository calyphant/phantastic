import type {
  ApiFailure,
  ApiResult,
  ApplyMigrationRequest,
  MigrationApplyLeaseState,
  MigrationResponse,
} from "#lib/api/types.ts";
import type { ApplyBlockerBranch, ApplyResubmitField } from "./apply-blocker-panel-branches";
import { selectApplyBlockerBranch } from "./apply-blocker-panel-branches";
import type { MigrationRecoveryKey } from "./failure-recovery";
import type { MigrationIdempotentSubmitGuard } from "./idempotency.svelte";
import { createMigrationIdempotentSubmitGuard } from "./idempotency.svelte";

/**
 * Payload fields the user has entered in the modal for the next submit.
 *
 * Kept separate from `ApplyMigrationRequest` so the modal can hold partially-
 * filled state (`force_apply` toggled on with an empty reason still not valid)
 * while the request builder decides which fields to include on the wire.
 */
export interface ApplyConfirmationInput {
  confirmed: boolean;
  confirmToken: string;
  backupId: string | null;
  forceApply: boolean;
  forceReason: string;
}

export const EMPTY_APPLY_INPUT: ApplyConfirmationInput = Object.freeze({
  confirmed: false,
  confirmToken: "",
  backupId: null,
  forceApply: false,
  forceReason: "",
});

/**
 * The set of fields the currently rendered blocker (if any) requires the user
 * to fill before the next submit is honored. Empty when no blocker is showing
 * or when the blocker is informational only (lock contention, generic).
 */
export type ApplyResubmitFieldSet = ReadonlySet<ApplyResubmitField>;

export type ApplyConfirmationPhase =
  | { kind: "idle" }
  | { kind: "submitting" }
  | { kind: "blocked"; branch: ApplyBlockerBranch; failure: ApiFailure }
  | { kind: "success"; migration: MigrationResponse }
  | { kind: "error"; failureType: MigrationRecoveryKey; failure: ApiFailure };

export interface ApplyConfirmationSnapshot {
  phase: ApplyConfirmationPhase;
  input: ApplyConfirmationInput;
  /** Fields the current blocker asks the modal to pre-fill; empty when idle/success/no blocker. */
  requiredFields: ApplyResubmitFieldSet;
  /** Latest lease state — surfaced so the modal can show holder info alongside the blocker. */
  applyLeaseState: MigrationApplyLeaseState | null;
}

export type ApplyFetcher = (
  connectionId: string,
  migrationId: string,
  body: ApplyMigrationRequest,
  signal: AbortSignal
) => Promise<ApiResult<MigrationResponse>>;

export type ClassifyFailure = (failure: ApiFailure) => MigrationRecoveryKey | "not_found";

export interface ApplyConfirmationOptions {
  connectionId: string;
  migration: MigrationResponse;
  fetch: ApplyFetcher;
  classifyFailure: ClassifyFailure;
  /** Whether the current viewer holds an admin role — drives the outside-apply-window branch. */
  viewerIsAdmin?: boolean;
  /** Optional injectable guard. Defaults to a fresh one per modal instance. */
  guard?: MigrationIdempotentSubmitGuard;
  /**
   * Called after a successful apply with the server's authoritative row.
   * Callers are responsible for downstream refresh (timeline, schema-epoch).
   */
  onSuccess?: (migration: MigrationResponse) => void;
  /** Called for non-abort exceptions from the fetcher. */
  onError?: (err: unknown) => void;
}

export interface ApplyConfirmationState {
  readonly snapshot: ApplyConfirmationSnapshot;
  /** Merge user input into the pending payload. */
  setInput(patch: Partial<ApplyConfirmationInput>): void;
  /** True iff the current blocker's required fields are all present on `input`. */
  readonly canSubmit: boolean;
  /**
   * Fire an apply attempt. Reuses the guard's idempotency key so a retry after
   * a blocker (network flake or backend-driven remediation) is a single logical
   * operation from the backend's perspective. Silently ignores when a submit is
   * already in flight.
   */
  submit(): Promise<void>;
  /** User cancelled — release the idempotency key so a re-open starts fresh. */
  cancel(): void;
  /** Poller / event hook feeds a fresh lease into the blocker context. */
  setApplyLeaseState(state: MigrationApplyLeaseState | null): void;
  dispose(): void;
}

const EMPTY_REQUIRED: ApplyResubmitFieldSet = new Set();

function requiredFieldsFor(branch: ApplyBlockerBranch | null): ApplyResubmitFieldSet {
  if (!branch || branch.resubmitFields.length === 0) return EMPTY_REQUIRED;
  return new Set(branch.resubmitFields);
}

function inputSatisfies(required: ApplyResubmitFieldSet, input: ApplyConfirmationInput): boolean {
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
 * Build the wire payload from user input.
 *
 * Only send fields the user has filled — the backend interprets missing keys
 * as "not requested," so a stray `force_apply: false` on the first submit would
 * still be honest, but sending `force_reason: ""` alongside a false toggle is
 * noise that shows up in force-apply audit rows. Kept exported for tests.
 */
export function buildApplyRequest(
  input: ApplyConfirmationInput,
  idempotencyKey: string
): ApplyMigrationRequest {
  const body: ApplyMigrationRequest = { idempotency_key: idempotencyKey };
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
 * State module for the apply confirmation modal (surface map § 4.3 row 3,
 * hosting § 4.2.4 apply blocker panel).
 *
 * Responsibilities:
 * - Own the idempotency key across submit → blocker → resubmit for one attempt,
 *   so a remediation retry is one operation on the backend, not two.
 * - Classify failures through the injected `classifyFailure` and turn them into
 *   `ApplyBlockerBranch` context the panel component renders directly.
 * - Fold the migration's own flags (`requires_confirmation`, `force_apply_allowed`,
 *   `approval_status`, `apply_lease_state`) into the blocker context so a first
 *   submit hits the right branch pre-emptively rather than after a round trip.
 * - Emit success to the caller, which owns downstream refresh (timeline row
 *   replace, schema-epoch bump). The state module never touches those stores
 *   directly — that keeps it testable in isolation and lets the promotion apply
 *   modal reuse it without pulling connection-scoped stores in.
 */
export function createApplyConfirmationState(
  options: ApplyConfirmationOptions
): ApplyConfirmationState {
  const guard = options.guard ?? createMigrationIdempotentSubmitGuard();
  const viewerIsAdmin = options.viewerIsAdmin ?? false;

  const initialLease = options.migration.apply_lease_state ?? null;
  const initialBranch = deriveInitialBranch(options.migration, viewerIsAdmin, initialLease);

  let snapshot = $state<ApplyConfirmationSnapshot>({
    phase: initialBranch
      ? { kind: "blocked", branch: initialBranch, failure: SYNTHETIC_FAILURE }
      : { kind: "idle" },
    input: { ...EMPTY_APPLY_INPUT },
    requiredFields: requiredFieldsFor(initialBranch),
    applyLeaseState: initialLease,
  });

  let inFlight = false;
  let controller: AbortController | null = null;
  let disposed = false;

  function setInput(patch: Partial<ApplyConfirmationInput>): void {
    if (disposed) return;
    snapshot = { ...snapshot, input: { ...snapshot.input, ...patch } };
  }

  function setApplyLeaseState(state: MigrationApplyLeaseState | null): void {
    if (disposed) return;
    snapshot = { ...snapshot, applyLeaseState: state };
    // A fresh lease can change the initial blocker (lock released → allow
    // submit; lock re-acquired → refresh the holder banner).
    if (snapshot.phase.kind === "blocked" && snapshot.phase.branch.id === "apply_lock_contention") {
      const branch = deriveInitialBranch(options.migration, viewerIsAdmin, state);
      snapshot = {
        ...snapshot,
        phase: branch ? { kind: "blocked", branch, failure: SYNTHETIC_FAILURE } : { kind: "idle" },
        requiredFields: requiredFieldsFor(branch),
      };
    }
  }

  async function submit(): Promise<void> {
    if (disposed || inFlight) return;
    const phase = snapshot.phase;
    if (phase.kind === "success" || phase.kind === "error") return;
    // Informational blocker without a remediation path — user must resolve
    // outside the modal (renew approval, wait for lock). Ignore the click.
    if (phase.kind === "blocked" && phase.branch.resubmitFields.length === 0) return;
    if (!inputSatisfies(snapshot.requiredFields, snapshot.input)) return;

    inFlight = true;
    controller?.abort();
    const localController = new AbortController();
    controller = localController;
    const key = guard.keyForAttempt();
    snapshot = { ...snapshot, phase: { kind: "submitting" } };

    try {
      const result = await options.fetch(
        options.connectionId,
        options.migration.id,
        buildApplyRequest(snapshot.input, key),
        localController.signal
      );
      // A cancel() or a superseding submit aborts the controller for this
      // request; any settlement after that is a stale result and must not
      // advance state — otherwise the user's cancel loses to a late success.
      if (disposed || localController.signal.aborted) return;
      if (result.ok) {
        guard.clear();
        snapshot = { ...snapshot, phase: { kind: "success", migration: result.data } };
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
    // `not_found` maps to a route-level not-found upstream — the modal has no
    // sensible remediation for a vanished migration; surface the raw failure so
    // the caller can close and refresh the timeline.
    if (classified === "not_found") {
      snapshot = {
        ...snapshot,
        phase: { kind: "error", failureType: "migration_not_found", failure },
      };
      return;
    }
    const branch = selectApplyBlockerBranch({
      failureType: classified,
      failure,
      applyLeaseState: snapshot.applyLeaseState,
      approvalStatus: options.migration.approval_status ?? null,
      requiresConfirmation: options.migration.requires_confirmation === true,
      forceApplyAllowed: options.migration.force_apply_allowed === true,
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
    controller?.abort();
    controller = null;
    guard.clear();
    // Reset input so a re-open of the modal starts from a clean slate; the
    // blocker branch derived from the migration flags is re-applied so the
    // next open still knows a confirmation was required.
    const branch = deriveInitialBranch(options.migration, viewerIsAdmin, snapshot.applyLeaseState);
    snapshot = {
      ...snapshot,
      input: { ...EMPTY_APPLY_INPUT },
      phase: branch ? { kind: "blocked", branch, failure: SYNTHETIC_FAILURE } : { kind: "idle" },
      requiredFields: requiredFieldsFor(branch),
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
      const phase = snapshot.phase;
      if (phase.kind === "submitting" || phase.kind === "success" || phase.kind === "error") {
        return false;
      }
      if (phase.kind === "blocked") {
        // An informational blocker (lock, expired approval, generic transport)
        // has no resubmit fields — user must resolve it outside the modal, so
        // submit stays disabled until the branch clears via lease update or
        // reload. Blockers with required fields become submittable once every
        // field is filled.
        if (phase.branch.resubmitFields.length === 0) return false;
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

/**
 * Pre-emptive blocker derived from the migration row itself.
 *
 * The list/detail response tells us whether the backend will demand a
 * confirmation token, a backup, an approval, or an active apply lock before
 * the first submit is even attempted. Deriving this up front means the modal
 * opens with the right form fields visible — the user isn't invited to click
 * "Apply" only to be told they need to fill something out.
 *
 * Only the pre-emptable subset is derived here. Everything else (conflicts,
 * safety checks, projection failures, privilege gaps) becomes visible only after
 * a submit round-trip, so those branches wait for the real classified failure.
 */
function deriveInitialBranch(
  migration: MigrationResponse,
  viewerIsAdmin: boolean,
  lease: MigrationApplyLeaseState | null
): ApplyBlockerBranch | null {
  if (lease && (lease.holder_id || lease.expires_at)) {
    return selectApplyBlockerBranch({
      failureType: "apply_lock_contention",
      applyLeaseState: lease,
      viewerIsAdmin,
    });
  }
  if (migration.requires_confirmation === true) {
    return selectApplyBlockerBranch({
      failureType: "confirmation_required",
      requiresConfirmation: true,
      viewerIsAdmin,
    });
  }
  // Approval expiry is the only approval-side branch the apply modal renders
  // directly; other approval states (pending, rejected) render as a header
  // status in the modal rather than as a blocker branch.
  if (migration.approval_status === "expired") {
    return selectApplyBlockerBranch({
      failureType: "expired_approval_request",
      approvalStatus: "expired",
      viewerIsAdmin,
    });
  }
  return null;
}

/**
 * Synthetic ApiFailure used when the initial blocker is derived from the
 * migration row rather than a real error response. The branch template only
 * reads `failure.error.request_id` on the generic branch, so an empty request
 * id here never appears in the UI — but the type wants a real object.
 */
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
