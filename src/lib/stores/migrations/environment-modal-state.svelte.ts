import type {
  ApiFailure,
  ApiResult,
  MigrationEnvironmentKind,
  MigrationEnvironmentPatchRequest,
  MigrationEnvironmentRequest,
  MigrationEnvironmentResponse,
} from "#lib/api/types.ts";
import type { MigrationRecoveryKey } from "./failure-recovery";

/**
 * Promotion environment create / edit modal state (surface map § 4.3 rows
 * "Environment create modal" and "Environment edit modal"). The two flows
 * share the same field validator because backend constraints — name 1..80
 * trimmed non-empty, `promotion_order` 0..10000, `kind` in a fixed enum —
 * are identical on create and edit; edit sends only the fields the user
 * touched, so a peer's parallel edit isn't clobbered.
 *
 * Environments do not take an `idempotency_key` today (§ 3308-3306 of the
 * API doc), so no idempotency guard is threaded through — submit-in-
 * flight protection is enough. If the backend ever adds one, wiring it
 * mirrors the apply-window flow one layer up.
 */

const NAME_MAX = 80;
const PROMOTION_ORDER_MIN = 0;
const PROMOTION_ORDER_MAX = 10000;

export const ENVIRONMENT_KINDS: readonly MigrationEnvironmentKind[] = [
  "development",
  "staging",
  "production",
  "custom",
];

export interface EnvironmentInput {
  connectionId: string;
  name: string;
  kind: MigrationEnvironmentKind;
  promotionOrder: number;
  requiresApproval: boolean;
  requiresBackup: boolean;
}

export interface EnvironmentValidationErrors {
  connectionId: string | null;
  name: string | null;
  promotionOrder: string | null;
}

export type EnvironmentModalPhase =
  | { kind: "idle" }
  | { kind: "submitting" }
  | { kind: "success"; environment: MigrationEnvironmentResponse }
  | {
      kind: "error";
      failureType: MigrationRecoveryKey | "not_found";
      failure: ApiFailure;
    };

export interface EnvironmentModalSnapshot {
  input: EnvironmentInput;
  original: EnvironmentInput;
  errors: EnvironmentValidationErrors;
  phase: EnvironmentModalPhase;
  dirty: boolean;
}

export type EnvironmentClassifyFailure = (
  failure: ApiFailure
) => MigrationRecoveryKey | "not_found";

export type EnvironmentCreateFetcher = (
  body: MigrationEnvironmentRequest,
  signal: AbortSignal
) => Promise<ApiResult<MigrationEnvironmentResponse>>;

export type EnvironmentEditFetcher = (
  environmentId: string,
  body: MigrationEnvironmentPatchRequest,
  signal: AbortSignal
) => Promise<ApiResult<MigrationEnvironmentResponse>>;

function validateInput(
  input: EnvironmentInput,
  requireConnectionId: boolean
): EnvironmentValidationErrors {
  const nameTrimmed = input.name.trim();
  const orderNaN = Number.isNaN(input.promotionOrder);
  return {
    connectionId:
      requireConnectionId && input.connectionId.trim().length === 0
        ? "Pick a connection to bind this environment to."
        : null,
    name:
      nameTrimmed.length === 0
        ? "Name is required."
        : nameTrimmed.length > NAME_MAX
          ? `Name must be ≤ ${NAME_MAX} characters.`
          : null,
    promotionOrder: orderNaN
      ? "Promotion order must be a number."
      : !Number.isInteger(input.promotionOrder)
        ? "Promotion order must be a whole number."
        : input.promotionOrder < PROMOTION_ORDER_MIN || input.promotionOrder > PROMOTION_ORDER_MAX
          ? `Promotion order must be between ${PROMOTION_ORDER_MIN} and ${PROMOTION_ORDER_MAX}.`
          : null,
  };
}

function hasError(errors: EnvironmentValidationErrors): boolean {
  return (Object.values(errors) as Array<string | null>).some((v) => v !== null);
}

function inputsEqual(a: EnvironmentInput, b: EnvironmentInput): boolean {
  return (
    a.connectionId === b.connectionId &&
    a.name.trim() === b.name.trim() &&
    a.kind === b.kind &&
    a.promotionOrder === b.promotionOrder &&
    a.requiresApproval === b.requiresApproval &&
    a.requiresBackup === b.requiresBackup
  );
}

function defaultInput(): EnvironmentInput {
  return {
    connectionId: "",
    name: "",
    kind: "custom",
    // Default matches the backend default so a freshly-created env slots at
    // the top of an empty pipeline; users tune it explicitly when adding
    // to an existing pipeline.
    promotionOrder: 0,
    requiresApproval: true,
    requiresBackup: false,
  };
}

function inputFromEnvironment(env: MigrationEnvironmentResponse): EnvironmentInput {
  return {
    connectionId: env.connection_id,
    name: env.name,
    kind: env.kind,
    promotionOrder: env.promotion_order,
    requiresApproval: env.requires_approval,
    requiresBackup: env.requires_backup,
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

// ─── Create modal ────────────────────────────────────────────────────────

export interface EnvironmentCreateStateOptions {
  fetch: EnvironmentCreateFetcher;
  classifyFailure: EnvironmentClassifyFailure;
  /**
   * Optional seed connection id. Set this when the modal is opened from a
   * page that already knows which connection the user was working with —
   * saves them clicking through the selector for the common case.
   */
  initialConnectionId?: string;
  onSuccess?: (environment: MigrationEnvironmentResponse) => void;
  onError?: (err: unknown) => void;
}

export interface EnvironmentCreateState {
  readonly snapshot: EnvironmentModalSnapshot;
  readonly canSubmit: boolean;
  setInput(patch: Partial<EnvironmentInput>): void;
  submit(): Promise<void>;
  cancel(): void;
  dispose(): void;
}

function makeSnapshot(
  input: EnvironmentInput,
  original: EnvironmentInput,
  requireConnectionId: boolean
): EnvironmentModalSnapshot {
  return {
    input,
    original,
    errors: validateInput(input, requireConnectionId),
    phase: { kind: "idle" },
    dirty: !inputsEqual(input, original),
  };
}

export function createEnvironmentCreateState(
  options: EnvironmentCreateStateOptions
): EnvironmentCreateState {
  const seed: EnvironmentInput = {
    ...defaultInput(),
    connectionId: options.initialConnectionId ?? "",
  };
  let snapshot = $state<EnvironmentModalSnapshot>(makeSnapshot(seed, seed, true));
  let inFlight = false;
  let controller: AbortController | null = null;
  let disposed = false;

  function applyInputPatch(patch: Partial<EnvironmentInput>): void {
    const nextInput: EnvironmentInput = { ...snapshot.input, ...patch };
    snapshot = {
      ...snapshot,
      input: nextInput,
      errors: validateInput(nextInput, true),
      dirty: !inputsEqual(nextInput, snapshot.original),
      phase: snapshot.phase.kind === "error" ? { kind: "idle" } : snapshot.phase,
    };
  }

  function setInput(patch: Partial<EnvironmentInput>): void {
    if (disposed) return;
    applyInputPatch(patch);
  }

  async function submit(): Promise<void> {
    if (disposed || inFlight) return;
    if (hasError(snapshot.errors)) return;
    if (snapshot.phase.kind !== "idle" && snapshot.phase.kind !== "error") return;

    inFlight = true;
    controller?.abort();
    const local = new AbortController();
    controller = local;
    snapshot = { ...snapshot, phase: { kind: "submitting" } };

    const body: MigrationEnvironmentRequest = {
      connection_id: snapshot.input.connectionId,
      name: snapshot.input.name.trim(),
      kind: snapshot.input.kind,
      promotion_order: snapshot.input.promotionOrder,
      requires_approval: snapshot.input.requiresApproval,
      requires_backup: snapshot.input.requiresBackup,
    };

    try {
      const result = await options.fetch(body, local.signal);
      if (disposed || local.signal.aborted) return;
      if (result.ok) {
        snapshot = { ...snapshot, phase: { kind: "success", environment: result.data } };
        options.onSuccess?.(result.data);
        return;
      }
      snapshot = {
        ...snapshot,
        phase: {
          kind: "error",
          failureType: options.classifyFailure(result),
          failure: result,
        },
      };
    } catch (err) {
      if (local.signal.aborted) return;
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

  function cancel(): void {
    if (disposed) return;
    controller?.abort();
    controller = null;
    if (snapshot.phase.kind !== "success") {
      snapshot = { ...snapshot, phase: { kind: "idle" } };
    }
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
      if (hasError(snapshot.errors)) return false;
      return snapshot.phase.kind === "idle" || snapshot.phase.kind === "error";
    },
    setInput,
    submit,
    cancel,
    dispose,
  };
}

// ─── Edit modal ──────────────────────────────────────────────────────────

export interface EnvironmentEditStateOptions {
  environment: MigrationEnvironmentResponse;
  fetch: EnvironmentEditFetcher;
  classifyFailure: EnvironmentClassifyFailure;
  onSuccess?: (environment: MigrationEnvironmentResponse) => void;
  onError?: (err: unknown) => void;
}

export interface EnvironmentEditState {
  readonly snapshot: EnvironmentModalSnapshot;
  readonly canSubmit: boolean;
  setInput(patch: Partial<EnvironmentInput>): void;
  submit(): Promise<void>;
  cancel(): void;
  dispose(): void;
}

export function createEnvironmentEditState(
  options: EnvironmentEditStateOptions
): EnvironmentEditState {
  const original = inputFromEnvironment(options.environment);
  const targetId = options.environment.id;
  // Edit is bound to an existing connection — the field isn't editable in
  // the UI, so we skip the connection-required error branch.
  let snapshot = $state<EnvironmentModalSnapshot>(makeSnapshot({ ...original }, original, false));
  let inFlight = false;
  let controller: AbortController | null = null;
  let disposed = false;

  function applyInputPatch(patch: Partial<EnvironmentInput>): void {
    const nextInput: EnvironmentInput = { ...snapshot.input, ...patch };
    snapshot = {
      ...snapshot,
      input: nextInput,
      errors: validateInput(nextInput, false),
      dirty: !inputsEqual(nextInput, snapshot.original),
      phase: snapshot.phase.kind === "error" ? { kind: "idle" } : snapshot.phase,
    };
  }

  function setInput(patch: Partial<EnvironmentInput>): void {
    if (disposed) return;
    applyInputPatch(patch);
  }

  async function submit(): Promise<void> {
    if (disposed || inFlight) return;
    if (!snapshot.dirty) return;
    if (hasError(snapshot.errors)) return;
    if (snapshot.phase.kind !== "idle" && snapshot.phase.kind !== "error") return;

    inFlight = true;
    controller?.abort();
    const local = new AbortController();
    controller = local;
    snapshot = { ...snapshot, phase: { kind: "submitting" } };

    // Send only fields the user actually changed. Guards against overwriting
    // a peer's edit that landed between open and save (patch semantics
    // documented on the endpoint).
    const body: MigrationEnvironmentPatchRequest = {};
    if (snapshot.input.name.trim() !== snapshot.original.name.trim()) {
      body.name = snapshot.input.name.trim();
    }
    if (snapshot.input.kind !== snapshot.original.kind) {
      body.kind = snapshot.input.kind;
    }
    if (snapshot.input.promotionOrder !== snapshot.original.promotionOrder) {
      body.promotion_order = snapshot.input.promotionOrder;
    }
    if (snapshot.input.requiresApproval !== snapshot.original.requiresApproval) {
      body.requires_approval = snapshot.input.requiresApproval;
    }
    if (snapshot.input.requiresBackup !== snapshot.original.requiresBackup) {
      body.requires_backup = snapshot.input.requiresBackup;
    }

    try {
      const result = await options.fetch(targetId, body, local.signal);
      if (disposed || local.signal.aborted) return;
      if (result.ok) {
        snapshot = { ...snapshot, phase: { kind: "success", environment: result.data } };
        options.onSuccess?.(result.data);
        return;
      }
      snapshot = {
        ...snapshot,
        phase: {
          kind: "error",
          failureType: options.classifyFailure(result),
          failure: result,
        },
      };
    } catch (err) {
      if (local.signal.aborted) return;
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

  function cancel(): void {
    if (disposed) return;
    controller?.abort();
    controller = null;
    if (snapshot.phase.kind !== "success") {
      snapshot = { ...snapshot, phase: { kind: "idle" } };
    }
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
      if (!snapshot.dirty) return false;
      if (hasError(snapshot.errors)) return false;
      return snapshot.phase.kind === "idle" || snapshot.phase.kind === "error";
    },
    setInput,
    submit,
    cancel,
    dispose,
  };
}

export type EnvironmentDeleteFetcher = (
  environmentId: string,
  signal: AbortSignal
) => Promise<ApiResult<void>>;

export type EnvironmentDeleteModalPhase =
  | { kind: "idle" }
  | { kind: "submitting" }
  | { kind: "deleted"; environmentId: string }
  | {
      kind: "error";
      failureType: MigrationRecoveryKey | "not_found";
      failure: ApiFailure;
    };

export interface EnvironmentDeleteStateOptions {
  environment: MigrationEnvironmentResponse;
  fetch: EnvironmentDeleteFetcher;
  classifyFailure: EnvironmentClassifyFailure;
  onSuccess?: (environmentId: string) => void;
  onError?: (err: unknown) => void;
}

export interface EnvironmentDeleteState {
  readonly snapshot: { phase: EnvironmentDeleteModalPhase };
  readonly canSubmit: boolean;
  submit(): Promise<void>;
  cancel(): void;
  dispose(): void;
}

export function createEnvironmentDeleteState(
  options: EnvironmentDeleteStateOptions
): EnvironmentDeleteState {
  const targetId = options.environment.id;
  let snapshot = $state<{ phase: EnvironmentDeleteModalPhase }>({ phase: { kind: "idle" } });
  let inFlight = false;
  let controller: AbortController | null = null;
  let disposed = false;

  async function submit(): Promise<void> {
    if (disposed || inFlight) return;
    if (snapshot.phase.kind !== "idle" && snapshot.phase.kind !== "error") return;

    inFlight = true;
    controller?.abort();
    const local = new AbortController();
    controller = local;
    snapshot = { phase: { kind: "submitting" } };

    try {
      const result = await options.fetch(targetId, local.signal);
      if (disposed || local.signal.aborted) return;
      if (result.ok) {
        snapshot = { phase: { kind: "deleted", environmentId: targetId } };
        options.onSuccess?.(targetId);
        return;
      }
      snapshot = {
        phase: {
          kind: "error",
          failureType: options.classifyFailure(result),
          failure: result,
        },
      };
    } catch (err) {
      if (local.signal.aborted) return;
      if (disposed) return;
      snapshot = {
        phase: { kind: "error", failureType: "unknown", failure: transportFailure(err) },
      };
      options.onError?.(err);
    } finally {
      inFlight = false;
    }
  }

  function cancel(): void {
    if (disposed) return;
    controller?.abort();
    controller = null;
    if (snapshot.phase.kind !== "deleted") {
      snapshot = { phase: { kind: "idle" } };
    }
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
      return snapshot.phase.kind === "idle" || snapshot.phase.kind === "error";
    },
    submit,
    cancel,
    dispose,
  };
}
