import type {
  ApiFailure,
  ApiResult,
  MigrationSeriesRequest,
  MigrationSeriesResponse,
} from "#lib/api/types.ts";
import type { MigrationRecoveryKey } from "./failure-recovery";
import type { MigrationIdempotentSubmitGuard } from "./idempotency.svelte";
import { createMigrationIdempotentSubmitGuard } from "./idempotency.svelte";

/**
 * Create series modal state (surface map § 4.3 row "Series create modal").
 *
 * Form fields correspond 1:1 with `MigrationSeriesRequest`; the `activate`
 * checkbox stays off by default because the § 4.1.4 acceptance calls out
 * that active-series switches drive downstream filter refreshes — asking
 * for an explicit opt-in avoids a create-and-cascade surprise.
 *
 * `series_limit_reached` is highlighted as a first-class error branch per
 * surface map § 4.3; every other failure classified through the shared map
 * lands in the generic error slot for the modal to render inline.
 */
export interface SeriesCreateInput {
  name: string;
  description: string;
  baseMigrationId: string | null;
  copyPendingChanges: boolean;
  activate: boolean;
}

export const EMPTY_CREATE_INPUT: SeriesCreateInput = Object.freeze({
  name: "",
  description: "",
  baseMigrationId: null,
  copyPendingChanges: false,
  activate: false,
});

export type SeriesCreatePhase =
  | { kind: "idle" }
  | { kind: "submitting" }
  | { kind: "success"; series: MigrationSeriesResponse }
  | { kind: "error"; failureType: MigrationRecoveryKey; failure: ApiFailure };

export interface SeriesCreateSnapshot {
  input: SeriesCreateInput;
  phase: SeriesCreatePhase;
  /** Client-side validation summary computed from `input`. */
  nameError: string | null;
  descriptionError: string | null;
}

export type SeriesCreateFetcher = (
  connectionId: string,
  body: MigrationSeriesRequest,
  signal: AbortSignal
) => Promise<ApiResult<MigrationSeriesResponse>>;

export type ClassifyFailure = (failure: ApiFailure) => MigrationRecoveryKey | "not_found";

export interface SeriesCreateOptions {
  connectionId: string;
  fetch: SeriesCreateFetcher;
  classifyFailure: ClassifyFailure;
  guard?: MigrationIdempotentSubmitGuard;
  initial?: Partial<SeriesCreateInput>;
  onSuccess?: (series: MigrationSeriesResponse) => void;
  onError?: (err: unknown) => void;
}

export interface SeriesCreateState {
  readonly snapshot: SeriesCreateSnapshot;
  readonly canSubmit: boolean;
  setInput(patch: Partial<SeriesCreateInput>): void;
  submit(): Promise<void>;
  cancel(): void;
  dispose(): void;
}

// Bounds mirror POST /{connection_id}/series in src/docs/api/migrations.md:
// name is "1-120 characters, trimmed, must be non-empty after trim" with no
// documented character-class restriction; description is "Max 4000
// characters, trimmed".
const MAX_NAME_LENGTH = 120;
const MAX_DESCRIPTION_LENGTH = 4000;

function validateName(name: string): string | null {
  const trimmed = name.trim();
  if (trimmed.length === 0) return "Name is required.";
  if (trimmed.length > MAX_NAME_LENGTH) return `Name must be ≤ ${MAX_NAME_LENGTH} characters.`;
  return null;
}

function validateDescription(description: string): string | null {
  const trimmed = description.trim();
  if (trimmed.length > MAX_DESCRIPTION_LENGTH) {
    return `Description must be ≤ ${MAX_DESCRIPTION_LENGTH} characters.`;
  }
  return null;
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

export function createSeriesCreateState(options: SeriesCreateOptions): SeriesCreateState {
  const guard = options.guard ?? createMigrationIdempotentSubmitGuard();

  const initialInput: SeriesCreateInput = { ...EMPTY_CREATE_INPUT, ...(options.initial ?? {}) };
  let snapshot = $state<SeriesCreateSnapshot>({
    input: initialInput,
    phase: { kind: "idle" },
    nameError: validateName(initialInput.name),
    descriptionError: validateDescription(initialInput.description),
  });

  let inFlight = false;
  let controller: AbortController | null = null;
  let disposed = false;

  function setInput(patch: Partial<SeriesCreateInput>): void {
    if (disposed) return;
    const nextInput = { ...snapshot.input, ...patch };
    snapshot = {
      ...snapshot,
      input: nextInput,
      nameError: validateName(nextInput.name),
      descriptionError: validateDescription(nextInput.description),
      // Any input change moves back to idle so a prior error banner clears
      // and the submit button reflects the new validity.
      phase: snapshot.phase.kind === "error" ? { kind: "idle" } : snapshot.phase,
    };
  }

  async function submit(): Promise<void> {
    if (disposed || inFlight) return;
    if (snapshot.nameError !== null || snapshot.descriptionError !== null) return;
    if (snapshot.phase.kind !== "idle" && snapshot.phase.kind !== "error") return;

    inFlight = true;
    controller?.abort();
    const local = new AbortController();
    controller = local;
    const key = guard.keyForAttempt();
    snapshot = { ...snapshot, phase: { kind: "submitting" } };

    const body: MigrationSeriesRequest = {
      name: snapshot.input.name.trim(),
      description: snapshot.input.description.trim() || null,
      base_migration_id: snapshot.input.baseMigrationId,
      copy_pending_changes: snapshot.input.copyPendingChanges,
      activate: snapshot.input.activate,
      idempotency_key: key,
    };

    try {
      const result = await options.fetch(options.connectionId, body, local.signal);
      if (disposed || local.signal.aborted) return;

      if (result.ok) {
        guard.clear();
        snapshot = { ...snapshot, phase: { kind: "success", series: result.data } };
        options.onSuccess?.(result.data);
        return;
      }

      const classified = options.classifyFailure(result);
      snapshot = {
        ...snapshot,
        phase: {
          kind: "error",
          failureType: classified === "not_found" ? "migration_not_found" : classified,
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
    guard.clear();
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
      if (snapshot.nameError !== null || snapshot.descriptionError !== null) return false;
      return snapshot.phase.kind === "idle" || snapshot.phase.kind === "error";
    },
    setInput,
    submit,
    cancel,
    dispose,
  };
}
