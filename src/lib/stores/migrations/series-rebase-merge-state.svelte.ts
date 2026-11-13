import type {
  ApiFailure,
  ApiResult,
  MigrationSeriesCompareResponse,
  MigrationSeriesMergeRequest,
  MigrationSeriesOperationRequest,
  MigrationSeriesOperationResponse,
} from "#lib/api/types.ts";
import type { MigrationRecoveryKey } from "./failure-recovery";
import type { MigrationIdempotentSubmitGuard } from "./idempotency.svelte";
import { createMigrationIdempotentSubmitGuard } from "./idempotency.svelte";

/**
 * Rebase and merge modal state (surface map § 4.3 rows "Series rebase modal" /
 * "Series merge modal", panel § 4.2.5).
 *
 * The two operations are unified here because they share the entire submit
 * envelope — idempotency guard, abort discipline, phase enum, stale-compare
 * re-check, operation-lock surfacing — and differ only in the request body
 * shape (merge adds `mode` + `squash_label`) and the fetcher target. A
 * `MigrationSeriesMergeStatus` of anything other than `"clean"` is a
 * pre-submit block that the panel forwards to the caller, so this module
 * never submits into a known-blocked comparison and never invents its own
 * merge policy.
 *
 * ### Stale-compare re-check (§ 4.2.5 acceptance)
 *
 * The compare snapshot the panel opens the modal with can go stale between
 * opening and confirming — a peer session applies a migration, activates a
 * different series, or another rebase closes a conflict window. Submitting
 * blindly would splice against a graph the reviewer never saw. The state
 * module holds the reference compare payload the modal opened with, and on
 * `submit()` re-fetches compare first; if the new response's fingerprint
 * (see `compareFingerprint`) differs from the reference, submit is refused
 * with a `stale_compare` phase carrying the fresh compare, and the caller
 * must re-confirm before another attempt.
 */
export type SeriesRebaseMergeOp = "rebase" | "merge";

export interface SeriesRebaseInput {
  op: "rebase";
  targetSeriesId: string;
  targetMigrationId: string | null;
}

export interface SeriesMergeInput {
  op: "merge";
  targetSeriesId: string;
  mode: "move" | "squash";
  squashLabel: string;
}

export type SeriesRebaseMergeInput = SeriesRebaseInput | SeriesMergeInput;

export type SeriesRebaseMergePhase =
  | { kind: "idle" }
  | { kind: "checking_stale" }
  | { kind: "submitting" }
  | {
      kind: "stale_compare";
      /** The comparison the modal opened with; kept so the panel can diff. */
      previous: MigrationSeriesCompareResponse;
      /** The freshly-re-fetched comparison the user must accept before resubmit. */
      current: MigrationSeriesCompareResponse;
    }
  | { kind: "success"; data: MigrationSeriesOperationResponse }
  | { kind: "error"; failureType: MigrationRecoveryKey; failure: ApiFailure };

export interface SeriesRebaseMergeSnapshot {
  input: SeriesRebaseMergeInput;
  phase: SeriesRebaseMergePhase;
  /** True once the fingerprint of the current compare matches the reference again. */
  compareIsFresh: boolean;
  /** Client-side validation summary; blocks submit while non-null. */
  inputError: string | null;
}

export type SeriesCompareFetcher = (
  connectionId: string,
  sourceSeriesId: string,
  targetSeriesId: string,
  signal: AbortSignal
) => Promise<ApiResult<MigrationSeriesCompareResponse>>;

export type SeriesRebaseFetcher = (
  connectionId: string,
  sourceSeriesId: string,
  body: MigrationSeriesOperationRequest,
  signal: AbortSignal
) => Promise<ApiResult<MigrationSeriesOperationResponse>>;

export type SeriesMergeFetcher = (
  connectionId: string,
  sourceSeriesId: string,
  body: MigrationSeriesMergeRequest,
  signal: AbortSignal
) => Promise<ApiResult<MigrationSeriesOperationResponse>>;

export type ClassifyFailure = (failure: ApiFailure) => MigrationRecoveryKey | "not_found";

export interface SeriesRebaseMergeOptions {
  connectionId: string;
  sourceSeriesId: string;
  /**
   * The comparison the modal is opening against. Kept as the fingerprint
   * reference for the stale-compare check.
   */
  referenceCompare: MigrationSeriesCompareResponse;
  input: SeriesRebaseMergeInput;
  compareFetcher: SeriesCompareFetcher;
  rebaseFetcher?: SeriesRebaseFetcher;
  mergeFetcher?: SeriesMergeFetcher;
  classifyFailure: ClassifyFailure;
  guard?: MigrationIdempotentSubmitGuard;
  onOperationLock?: (seriesId: string, message: string | null) => void;
  onSuccess?: (data: MigrationSeriesOperationResponse) => void;
  onError?: (err: unknown) => void;
}

export interface SeriesRebaseMergeState {
  readonly snapshot: SeriesRebaseMergeSnapshot;
  readonly canSubmit: boolean;
  setInput(patch: Partial<SeriesRebaseInput> | Partial<SeriesMergeInput>): void;
  /**
   * Adopt the freshly-fetched comparison shown in the `stale_compare` phase
   * as the new reference and return to idle, ready for another submit.
   */
  acceptFreshCompare(): void;
  submit(): Promise<void>;
  cancel(): void;
  dispose(): void;
}

/**
 * A structural fingerprint of a compare response — enough to detect the
 * shape-level changes that would invalidate a rebase/merge decision without
 * a full deep-equality pass. Kept intentionally coarse: we care about
 * "would a human reviewer look at this differently" not "did any byte change."
 *
 * Fields:
 * - `merge_status` — the primary block/allow signal.
 * - `common_ancestor.id` — a shifted ancestor changes what gets moved/squashed.
 * - `only_in_source` / `only_in_target` id sets — either side gaining or
 *   losing migrations changes the outcome.
 * - `warnings.length` — new warnings are worth re-reading.
 */
export function compareFingerprint(compare: MigrationSeriesCompareResponse): string {
  const src = compare.migrations_only_in_source
    .map((m) => m.id)
    .sort()
    .join(",");
  const tgt = compare.migrations_only_in_target
    .map((m) => m.id)
    .sort()
    .join(",");
  const ancestor = compare.common_ancestor?.id ?? "";
  return [compare.merge_status, ancestor, src, tgt, String(compare.warnings.length)].join("|");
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

// squash_label bound mirrors POST /{connection_id}/series/{source_series_id}/merge
// in src/docs/api/migrations.md: "1-255 characters, trimmed."
const MAX_SQUASH_LABEL_LENGTH = 255;

function validateInput(input: SeriesRebaseMergeInput): string | null {
  if (!input.targetSeriesId) return "Pick a target series.";
  if (input.op === "merge" && input.mode === "squash") {
    const label = input.squashLabel.trim();
    if (label.length === 0) return "Squash label is required.";
    if (label.length > MAX_SQUASH_LABEL_LENGTH) {
      return `Squash label must be ≤ ${MAX_SQUASH_LABEL_LENGTH} characters.`;
    }
  }
  return null;
}

export function createSeriesRebaseMergeState(
  options: SeriesRebaseMergeOptions
): SeriesRebaseMergeState {
  const guard = options.guard ?? createMigrationIdempotentSubmitGuard();

  const initialInput: SeriesRebaseMergeInput = options.input;
  const referenceFingerprint = compareFingerprint(options.referenceCompare);

  let snapshot = $state<SeriesRebaseMergeSnapshot>({
    input: initialInput,
    phase: { kind: "idle" },
    compareIsFresh: true,
    inputError: validateInput(initialInput),
  });

  let currentReferenceFingerprint = referenceFingerprint;
  let currentReference = options.referenceCompare;
  let inFlight = false;
  let controller: AbortController | null = null;
  let disposed = false;

  function setInput(patch: Partial<SeriesRebaseInput> | Partial<SeriesMergeInput>): void {
    if (disposed) return;
    const nextInput = { ...snapshot.input, ...patch } as SeriesRebaseMergeInput;
    snapshot = {
      ...snapshot,
      input: nextInput,
      inputError: validateInput(nextInput),
      phase: snapshot.phase.kind === "error" ? { kind: "idle" } : snapshot.phase,
    };
  }

  function acceptFreshCompare(): void {
    if (disposed) return;
    if (snapshot.phase.kind !== "stale_compare") return;
    currentReference = snapshot.phase.current;
    currentReferenceFingerprint = compareFingerprint(snapshot.phase.current);
    // Idempotency is scoped to a single logical intent; the user just
    // acknowledged that the world changed under them, so the next attempt
    // is a NEW intent — rotate the key so the backend doesn't dedupe it
    // against the pre-refresh submit that never made it out.
    guard.rotate();
    snapshot = { ...snapshot, phase: { kind: "idle" }, compareIsFresh: true };
  }

  async function submit(): Promise<void> {
    if (disposed || inFlight) return;
    if (snapshot.inputError !== null) return;
    if (currentReference.merge_status !== "clean") return;
    if (snapshot.phase.kind !== "idle" && snapshot.phase.kind !== "error") return;

    inFlight = true;
    controller?.abort();
    const local = new AbortController();
    controller = local;
    snapshot = { ...snapshot, phase: { kind: "checking_stale" } };

    let freshCompare: MigrationSeriesCompareResponse;
    try {
      const compareResult = await options.compareFetcher(
        options.connectionId,
        options.sourceSeriesId,
        snapshot.input.targetSeriesId,
        local.signal
      );
      if (disposed || local.signal.aborted) return;

      if (!compareResult.ok) {
        const classified = options.classifyFailure(compareResult);
        snapshot = {
          ...snapshot,
          phase: {
            kind: "error",
            failureType: classified === "not_found" ? "migration_not_found" : classified,
            failure: compareResult,
          },
        };
        inFlight = false;
        return;
      }
      freshCompare = compareResult.data;
    } catch (err) {
      if (local.signal.aborted) return;
      if (disposed) return;
      snapshot = {
        ...snapshot,
        phase: { kind: "error", failureType: "unknown", failure: transportFailure(err) },
      };
      options.onError?.(err);
      inFlight = false;
      return;
    }

    const freshFingerprint = compareFingerprint(freshCompare);
    if (freshFingerprint !== currentReferenceFingerprint) {
      snapshot = {
        ...snapshot,
        phase: {
          kind: "stale_compare",
          previous: currentReference,
          current: freshCompare,
        },
        compareIsFresh: false,
      };
      inFlight = false;
      return;
    }

    // Compare has not shifted — proceed to the real operation.
    const key = guard.keyForAttempt();
    snapshot = { ...snapshot, phase: { kind: "submitting" } };

    try {
      const result = await runOperation(snapshot.input, key, local.signal);
      if (disposed || local.signal.aborted) return;

      if (result.ok) {
        guard.clear();
        snapshot = { ...snapshot, phase: { kind: "success", data: result.data } };
        // Adopt the refreshed comparison so a follow-up on the same modal
        // (e.g. reviewer opens rebase again after inspecting) sees the new
        // state as authoritative.
        currentReference = result.data.comparison;
        currentReferenceFingerprint = compareFingerprint(result.data.comparison);
        options.onSuccess?.(result.data);
        return;
      }

      const classified = options.classifyFailure(result);
      const failureType: MigrationRecoveryKey =
        classified === "not_found" ? "migration_not_found" : classified;
      snapshot = { ...snapshot, phase: { kind: "error", failureType, failure: result } };

      if (failureType === "series_operation_lock_contention") {
        const detail = result.error.detail;
        const message =
          typeof detail === "string"
            ? detail
            : detail && typeof detail === "object" && !Array.isArray(detail) && "message" in detail
              ? typeof (detail as { message?: unknown }).message === "string"
                ? (detail as { message: string }).message
                : null
              : null;
        options.onOperationLock?.(options.sourceSeriesId, message);
      }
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

  function runOperation(
    input: SeriesRebaseMergeInput,
    idempotencyKey: string,
    signal: AbortSignal
  ): Promise<ApiResult<MigrationSeriesOperationResponse>> {
    if (input.op === "rebase") {
      if (!options.rebaseFetcher) {
        return Promise.reject(new Error("rebaseFetcher not provided for rebase operation"));
      }
      const body: MigrationSeriesOperationRequest = {
        target_series_id: input.targetSeriesId,
        target_migration_id: input.targetMigrationId,
        idempotency_key: idempotencyKey,
      };
      return options.rebaseFetcher(options.connectionId, options.sourceSeriesId, body, signal);
    }
    if (!options.mergeFetcher) {
      return Promise.reject(new Error("mergeFetcher not provided for merge operation"));
    }
    const body: MigrationSeriesMergeRequest = {
      target_series_id: input.targetSeriesId,
      mode: input.mode,
      squash_label: input.mode === "squash" ? input.squashLabel.trim() : undefined,
      idempotency_key: idempotencyKey,
    };
    return options.mergeFetcher(options.connectionId, options.sourceSeriesId, body, signal);
  }

  function cancel(): void {
    if (disposed) return;
    controller?.abort();
    controller = null;
    guard.clear();
    if (snapshot.phase.kind !== "success") {
      snapshot = { ...snapshot, phase: { kind: "idle" }, compareIsFresh: true };
    }
    inFlight = false;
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
      if (snapshot.inputError !== null) return false;
      if (snapshot.phase.kind === "stale_compare") return false;
      // Per the compare endpoint's documented frontend contract: "If
      // merge_status is clean, enable the merge/rebase buttons." A non-clean
      // reference blocks submit rather than relying solely on the backend's
      // governance block.
      if (currentReference.merge_status !== "clean") return false;
      return snapshot.phase.kind === "idle" || snapshot.phase.kind === "error";
    },
    setInput,
    acceptFreshCompare,
    submit,
    cancel,
    dispose,
  };
}
