import type {
  ApiFailure,
  ApiResult,
  CreateMigrationRequest,
  MigrationAffectedObject,
  MigrationCreateGeneratedBy,
  MigrationResponse,
  MigrationSeriesSimulationResponse,
  MigrationSimulationRequest,
  ValidateMigrationRequest,
  ValidateMigrationResponse,
} from "$lib/api/types";
import type { MigrationRecoveryKey } from "./failure-recovery";
import type { MigrationIdempotentSubmitGuard } from "./idempotency.svelte";
import { createMigrationIdempotentSubmitGuard } from "./idempotency.svelte";

/**
 * Cross-domain save-change modal state (surface map § 4.4.3 + § 5).
 *
 * Six sources feed this same modal: schema editor, table designer, table
 * settings, AI SQL, manual create, history diff. Every caller passes a
 * backend-authored SQL/label/affected-objects payload plus a list of typed
 * refresh targets to execute on success. The modal never invents SQL, risk,
 * order, or conflict state — it only orchestrates validate → optional
 * simulate → create, then hands control back so the caller runs its refreshes.
 *
 * Contract enforced here (§ 5):
 * - Validate is always required before create. `submit()` refuses while
 *   validation is idle/invalid/in-flight.
 * - Simulate is optional; a failed simulation surfaces warnings but does NOT
 *   authorize or block create.
 * - Series handling: `CreateMigrationRequest` currently has no `series_id`
 *   field, so `activeSeriesId` is display-only and `requestedSeriesId` is
 *   dropped from the wire payload. `allowSeriesSelection` reserves the seam
 *   for when the backend adds `series_id` to `create`.
 * - Active-series drift: `markActiveSeriesStale()` sets a flag that disables
 *   `submit` until the caller refreshes and re-opens the modal.
 */
export type MigrationSaveChangeSource =
  | "schema_editor"
  | "table_designer"
  | "table_settings"
  | "ai_sql"
  | "manual"
  | "history_diff";

export type MigrationSaveRefreshTarget =
  | "schema"
  | "table_schema"
  | "table_overview"
  | "pending_changes"
  | "timeline"
  | "migration_detail"
  | "schema_epoch"
  | "ai_task";

export interface MigrationSaveChangePayload {
  source: MigrationSaveChangeSource;
  workspaceSlug: string;
  connectionId: string;
  tableName?: string | null;
  title: string;
  changeSummary: string;
  generatedSql: string;
  generatedDownSql?: string | null;
  suggestedLabel?: string | null;
  generatedBy: MigrationCreateGeneratedBy;
  affectedObjects: MigrationAffectedObject[];
  schemaEpoch?: number | null;
  schemaChecksum?: string | null;
  activeSeriesId?: string | null;
  requestedSeriesId?: string | null;
  allowSeriesSelection: boolean;
  requiresSimulation?: boolean;
  simulationRequest?: MigrationSimulationRequest;
  callerRefresh: MigrationSaveRefreshTarget[];
  callerMetadata: Record<string, unknown>;
}

export type ValidationPhase =
  | { kind: "idle" }
  | { kind: "validating" }
  | { kind: "valid"; data: ValidateMigrationResponse }
  | { kind: "invalid"; error: string }
  | { kind: "network_error"; message: string };

export type SimulationPhase =
  | { kind: "idle" }
  | { kind: "simulating" }
  | { kind: "simulated"; data: MigrationSeriesSimulationResponse }
  | { kind: "error"; message: string };

export type SubmissionPhase =
  | { kind: "idle" }
  | { kind: "submitting" }
  | { kind: "success"; migration: MigrationResponse }
  | { kind: "error"; failureType: MigrationRecoveryKey; failure: ApiFailure };

export interface SaveChangeSnapshot {
  payload: MigrationSaveChangePayload;
  label: string;
  validation: ValidationPhase;
  simulation: SimulationPhase;
  submission: SubmissionPhase;
  /**
   * True when the caller has signaled that the active series drifted while
   * this modal was open (§ 5 "Active-series drift"). Submit is disabled until
   * the caller closes and re-opens the modal with the fresh series.
   */
  activeSeriesStale: boolean;
}

export type ValidateFetcher = (
  connectionId: string,
  body: ValidateMigrationRequest,
  signal: AbortSignal
) => Promise<ApiResult<ValidateMigrationResponse>>;

export type SimulateFetcher = (
  connectionId: string,
  seriesId: string,
  body: MigrationSimulationRequest,
  signal: AbortSignal
) => Promise<ApiResult<MigrationSeriesSimulationResponse>>;

export type CreateFetcher = (
  connectionId: string,
  body: CreateMigrationRequest,
  signal: AbortSignal
) => Promise<ApiResult<MigrationResponse>>;

export type ClassifyCreateFailure = (
  failure: ApiFailure
) => MigrationRecoveryKey | "not_found";

export interface SaveChangeFetchers {
  validate: ValidateFetcher;
  create: CreateFetcher;
  simulate?: SimulateFetcher;
  classifyFailure: ClassifyCreateFailure;
}

export interface SaveChangeStateOptions {
  payload: MigrationSaveChangePayload;
  fetchers: SaveChangeFetchers;
  guard?: MigrationIdempotentSubmitGuard;
  /**
   * Emits after a 201 with the created migration. Callers execute their
   * `callerRefresh[]` list here — the state module never fans out refreshes.
   */
  onSuccess?: (migration: MigrationResponse) => void;
  onError?: (err: unknown) => void;
}

export interface SaveChangeState {
  readonly snapshot: SaveChangeSnapshot;
  readonly canSubmit: boolean;
  readonly canSimulate: boolean;
  setLabel(label: string): void;
  validate(): Promise<void>;
  simulate(): Promise<void>;
  submit(): Promise<void>;
  markActiveSeriesStale(): void;
  cancel(): void;
  dispose(): void;
}

export function createSaveChangeState(
  options: SaveChangeStateOptions
): SaveChangeState {
  const guard = options.guard ?? createMigrationIdempotentSubmitGuard();

  let snapshot = $state<SaveChangeSnapshot>({
    payload: options.payload,
    label: options.payload.suggestedLabel?.trim() ?? "",
    validation: { kind: "idle" },
    simulation: { kind: "idle" },
    submission: { kind: "idle" },
    activeSeriesStale: false,
  });

  let disposed = false;
  let validateController: AbortController | null = null;
  let simulateController: AbortController | null = null;
  let submitController: AbortController | null = null;

  function setLabel(label: string): void {
    if (disposed) return;
    snapshot = { ...snapshot, label };
  }

  async function validate(): Promise<void> {
    if (disposed) return;
    validateController?.abort();
    const ctrl = new AbortController();
    validateController = ctrl;

    snapshot = { ...snapshot, validation: { kind: "validating" } };

    try {
      const result = await options.fetchers.validate(
        options.payload.connectionId,
        { up_sql: options.payload.generatedSql },
        ctrl.signal
      );
      if (disposed || ctrl.signal.aborted) return;
      if (result.ok) {
        if (result.data.syntax_valid) {
          snapshot = { ...snapshot, validation: { kind: "valid", data: result.data } };
        } else {
          snapshot = {
            ...snapshot,
            validation: {
              kind: "invalid",
              error: result.data.validation_error ?? "SQL failed validation.",
            },
          };
        }
      } else {
        snapshot = {
          ...snapshot,
          validation: {
            kind: "network_error",
            message: extractMessage(result),
          },
        };
      }
    } catch (err) {
      if (ctrl.signal.aborted || disposed) return;
      snapshot = {
        ...snapshot,
        validation: {
          kind: "network_error",
          message: err instanceof Error ? err.message : "Validation failed.",
        },
      };
    }
  }

  async function simulate(): Promise<void> {
    if (disposed) return;
    if (!options.fetchers.simulate) return;
    // Simulation runs against a series head. Without an active series the
    // simulate endpoint has nothing to project against, so we skip silently —
    // the modal treats simulation as a preview, never a gate.
    const seriesId = options.payload.activeSeriesId;
    if (!seriesId) return;

    simulateController?.abort();
    const ctrl = new AbortController();
    simulateController = ctrl;

    const body: MigrationSimulationRequest = options.payload.simulationRequest ?? {};

    snapshot = { ...snapshot, simulation: { kind: "simulating" } };

    try {
      const result = await options.fetchers.simulate(
        options.payload.connectionId,
        seriesId,
        body,
        ctrl.signal
      );
      if (disposed || ctrl.signal.aborted) return;
      if (result.ok) {
        snapshot = { ...snapshot, simulation: { kind: "simulated", data: result.data } };
      } else {
        snapshot = {
          ...snapshot,
          simulation: { kind: "error", message: extractMessage(result) },
        };
      }
    } catch (err) {
      if (ctrl.signal.aborted || disposed) return;
      snapshot = {
        ...snapshot,
        simulation: {
          kind: "error",
          message: err instanceof Error ? err.message : "Simulation failed.",
        },
      };
    }
  }

  async function submit(): Promise<void> {
    if (disposed) return;
    if (snapshot.submission.kind === "submitting") return;
    if (snapshot.activeSeriesStale) return;
    if (snapshot.validation.kind !== "valid") return;
    if (!snapshot.label.trim()) return;

    submitController?.abort();
    const ctrl = new AbortController();
    submitController = ctrl;

    // § 5: series_id is not part of CreateMigrationRequest today; even when
    // `allowSeriesSelection` is true we omit it from the wire payload until
    // the backend adds the field. The guard's key still leaves the client
    // as `idempotency_key` inside the body for future backend use.
    guard.keyForAttempt();
    const body: CreateMigrationRequest = {
      label: snapshot.label.trim(),
      up_sql: options.payload.generatedSql,
      generated_by: options.payload.generatedBy,
    };
    if (options.payload.generatedDownSql) {
      body.down_sql = options.payload.generatedDownSql;
    }

    snapshot = { ...snapshot, submission: { kind: "submitting" } };

    try {
      const result = await options.fetchers.create(
        options.payload.connectionId,
        body,
        ctrl.signal
      );
      if (disposed || ctrl.signal.aborted) return;
      if (result.ok) {
        guard.clear();
        snapshot = { ...snapshot, submission: { kind: "success", migration: result.data } };
        options.onSuccess?.(result.data);
        return;
      }
      const classified = options.fetchers.classifyFailure(result);
      snapshot = {
        ...snapshot,
        submission: {
          kind: "error",
          failureType: classified === "not_found" ? "migration_not_found" : classified,
          failure: result,
        },
      };
    } catch (err) {
      if (ctrl.signal.aborted || disposed) return;
      snapshot = {
        ...snapshot,
        submission: {
          kind: "error",
          failureType: "unknown",
          failure: transportFailure(err),
        },
      };
      options.onError?.(err);
    }
  }

  function markActiveSeriesStale(): void {
    if (disposed) return;
    if (snapshot.activeSeriesStale) return;
    snapshot = { ...snapshot, activeSeriesStale: true };
  }

  function cancel(): void {
    if (disposed) return;
    validateController?.abort();
    simulateController?.abort();
    submitController?.abort();
    guard.clear();
    // A non-success cancel returns validation/simulation/submission to idle
    // so a reopen starts a fresh validate. Success is preserved so a caller
    // that leaves the modal mounted for a short beat still sees the outcome.
    if (snapshot.submission.kind !== "success") {
      snapshot = {
        ...snapshot,
        validation: { kind: "idle" },
        simulation: { kind: "idle" },
        submission: { kind: "idle" },
      };
    }
  }

  function dispose(): void {
    if (disposed) return;
    disposed = true;
    validateController?.abort();
    simulateController?.abort();
    submitController?.abort();
  }

  return {
    get snapshot() {
      return snapshot;
    },
    get canSubmit() {
      if (disposed) return false;
      if (snapshot.submission.kind === "submitting" || snapshot.submission.kind === "success") return false;
      if (snapshot.activeSeriesStale) return false;
      if (snapshot.validation.kind !== "valid") return false;
      if (!snapshot.label.trim()) return false;
      return true;
    },
    get canSimulate() {
      if (disposed) return false;
      if (!options.fetchers.simulate) return false;
      if (!options.payload.activeSeriesId) return false;
      if (snapshot.simulation.kind === "simulating") return false;
      return true;
    },
    setLabel,
    validate,
    simulate,
    submit,
    markActiveSeriesStale,
    cancel,
    dispose,
  };
}

function extractMessage(failure: ApiFailure): string {
  const detail = failure.error.detail;
  if (typeof detail === "string") return detail;
  if (detail && typeof detail === "object" && "message" in detail) {
    const d = detail as { message?: string };
    if (typeof d.message === "string") return d.message;
  }
  return failure.error.error;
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
