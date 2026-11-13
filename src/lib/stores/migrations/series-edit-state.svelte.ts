import type {
  ApiFailure,
  ApiResult,
  MigrationSeriesPatchRequest,
  MigrationSeriesResponse,
} from "#lib/api/types.ts";
import type { MigrationRecoveryKey } from "./failure-recovery";
import type { MigrationIdempotentSubmitGuard } from "./idempotency.svelte";
import { createMigrationIdempotentSubmitGuard } from "./idempotency.svelte";

/**
 * Edit series modal state (surface map § 4.3 row "Series edit modal").
 *
 * Only the three patchable fields (`name`, `description`, `retention_hold`)
 * are surfaced. `base_migration_id` is create-only on the wire, and the
 * activation state has its own modal — trying to bundle either here would
 * pretend the endpoint is more permissive than it is.
 *
 * The submit only sends fields the user actually changed. This keeps the
 * modal safe against a peer session's edits landing between open and save:
 * a field the user didn't touch stays on the current server value instead
 * of being clobbered by the value we happened to read at open time.
 */
export interface SeriesEditInput {
  name: string;
  description: string;
  retentionHold: boolean;
}

export type SeriesEditPhase =
  | { kind: "idle" }
  | { kind: "submitting" }
  | { kind: "success"; series: MigrationSeriesResponse }
  | { kind: "error"; failureType: MigrationRecoveryKey; failure: ApiFailure };

export interface SeriesEditSnapshot {
  input: SeriesEditInput;
  original: SeriesEditInput;
  phase: SeriesEditPhase;
  nameError: string | null;
  descriptionError: string | null;
  /** True when at least one field differs from the row that opened the modal. */
  dirty: boolean;
}

export type SeriesEditFetcher = (
  connectionId: string,
  seriesId: string,
  body: MigrationSeriesPatchRequest,
  signal: AbortSignal
) => Promise<ApiResult<MigrationSeriesResponse>>;

export type ClassifyFailure = (failure: ApiFailure) => MigrationRecoveryKey | "not_found";

export interface SeriesEditOptions {
  connectionId: string;
  series: MigrationSeriesResponse;
  fetch: SeriesEditFetcher;
  classifyFailure: ClassifyFailure;
  guard?: MigrationIdempotentSubmitGuard;
  onSuccess?: (series: MigrationSeriesResponse) => void;
  onError?: (err: unknown) => void;
}

export interface SeriesEditState {
  readonly snapshot: SeriesEditSnapshot;
  readonly canSubmit: boolean;
  setInput(patch: Partial<SeriesEditInput>): void;
  submit(): Promise<void>;
  cancel(): void;
  dispose(): void;
}

// Bounds mirror PATCH /{connection_id}/series/{series_id} in
// src/docs/api/migrations.md: name is "1-120 characters, trimmed" with no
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

function toInput(series: MigrationSeriesResponse): SeriesEditInput {
  return {
    name: series.name,
    description: series.description ?? "",
    retentionHold: series.retention_hold,
  };
}

function isDirty(input: SeriesEditInput, original: SeriesEditInput): boolean {
  return (
    input.name.trim() !== original.name.trim() ||
    input.description.trim() !== original.description.trim() ||
    input.retentionHold !== original.retentionHold
  );
}

export function createSeriesEditState(options: SeriesEditOptions): SeriesEditState {
  const guard = options.guard ?? createMigrationIdempotentSubmitGuard();

  const original = toInput(options.series);
  let snapshot = $state<SeriesEditSnapshot>({
    input: { ...original },
    original,
    phase: { kind: "idle" },
    nameError: null,
    descriptionError: null,
    dirty: false,
  });

  let inFlight = false;
  let controller: AbortController | null = null;
  let disposed = false;

  function setInput(patch: Partial<SeriesEditInput>): void {
    if (disposed) return;
    const nextInput = { ...snapshot.input, ...patch };
    snapshot = {
      ...snapshot,
      input: nextInput,
      nameError: validateName(nextInput.name),
      descriptionError: validateDescription(nextInput.description),
      dirty: isDirty(nextInput, snapshot.original),
      phase: snapshot.phase.kind === "error" ? { kind: "idle" } : snapshot.phase,
    };
  }

  async function submit(): Promise<void> {
    if (disposed || inFlight) return;
    if (!snapshot.dirty) return;
    if (snapshot.nameError !== null || snapshot.descriptionError !== null) return;
    if (snapshot.phase.kind !== "idle" && snapshot.phase.kind !== "error") return;

    inFlight = true;
    controller?.abort();
    const local = new AbortController();
    controller = local;
    const key = guard.keyForAttempt();
    snapshot = { ...snapshot, phase: { kind: "submitting" } };

    const body: MigrationSeriesPatchRequest = { idempotency_key: key };
    if (snapshot.input.name.trim() !== snapshot.original.name.trim()) {
      body.name = snapshot.input.name.trim();
    }
    if (snapshot.input.description.trim() !== snapshot.original.description.trim()) {
      body.description = snapshot.input.description.trim() || null;
    }
    if (snapshot.input.retentionHold !== snapshot.original.retentionHold) {
      body.retention_hold = snapshot.input.retentionHold;
    }

    try {
      const result = await options.fetch(
        options.connectionId,
        options.series.id,
        body,
        local.signal
      );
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
      if (!snapshot.dirty) return false;
      if (snapshot.nameError !== null || snapshot.descriptionError !== null) return false;
      return snapshot.phase.kind === "idle" || snapshot.phase.kind === "error";
    },
    setInput,
    submit,
    cancel,
    dispose,
  };
}
