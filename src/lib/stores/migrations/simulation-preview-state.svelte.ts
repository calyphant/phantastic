import type {
  ApiFailure,
  ApiResult,
  MigrationSeriesSimulationDetail,
  MigrationSimulationRequest,
} from "#lib/api/types.ts";

/**
 * Standalone simulation-preview state for surface map § 4.2.6.
 *
 * The save-change modal has its own inline simulate() flow because simulation
 * is one of several tightly-coupled sub-loads there (validate → save). The
 * series page needs a preview that lives on its own, independent of any
 * mutation: pick a series, run it, read the projection, done.
 *
 * Preview-only mandate (§ 4.2.6): the state module never claims the projection
 * is authoritative. `simulate` is the one call; the panel shows the returned
 * `projection_confidence` explicitly so a `low` result reads as "don't trust
 * this alone" rather than a silent gate.
 */
export type SimulationFetcher = (
  connectionId: string,
  seriesId: string,
  body: MigrationSimulationRequest,
  signal: AbortSignal
) => Promise<ApiResult<MigrationSeriesSimulationDetail>>;

export type SimulationPhase =
  | { kind: "idle" }
  | { kind: "running" }
  | { kind: "ready"; data: MigrationSeriesSimulationDetail }
  | { kind: "error"; message: string; failure: ApiFailure };

export type SimulationFilterErrors = Partial<
  Record<"schema_name" | "table_name" | "object_name", string>
>;

export interface SimulationSnapshot {
  connectionId: string;
  seriesId: string | null;
  filters: MigrationSimulationRequest;
  /** Client-side validation for `filters`, keyed by field. Empty when all valid. */
  filterErrors: SimulationFilterErrors;
  phase: SimulationPhase;
  /** Last-run inputs — surfaced so the panel can show "results are for X" when filters have since changed. */
  lastRun: {
    seriesId: string;
    filters: MigrationSimulationRequest;
  } | null;
}

export interface SimulationPreviewOptions {
  connectionId: string;
  fetch: SimulationFetcher;
  seriesId?: string | null;
  initialFilters?: MigrationSimulationRequest;
  onError?: (err: unknown) => void;
}

export interface SimulationPreviewState {
  readonly snapshot: SimulationSnapshot;
  /** True when there is a series id and no request is currently in flight. */
  readonly canRun: boolean;
  /** True when the last-run inputs differ from the current inputs. */
  readonly stale: boolean;
  setSeries(seriesId: string | null): void;
  setFilters(patch: Partial<MigrationSimulationRequest>): void;
  run(): Promise<void>;
  reset(): void;
  dispose(): void;
}

function extractMessage(failure: ApiFailure): string {
  const detail = failure.error.detail;
  if (typeof detail === "string") return detail;
  if (detail && typeof detail === "object" && !Array.isArray(detail) && "message" in detail) {
    const m = (detail as { message?: unknown }).message;
    if (typeof m === "string") return m;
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

function filtersEqual(a: MigrationSimulationRequest, b: MigrationSimulationRequest): boolean {
  return (
    (a.schema_name ?? null) === (b.schema_name ?? null) &&
    (a.target_kind ?? null) === (b.target_kind ?? null) &&
    (a.table_name ?? null) === (b.table_name ?? null) &&
    (a.object_name ?? null) === (b.object_name ?? null)
  );
}

// Bounds mirror POST /{connection_id}/series/{series_id}/simulate in
// src/docs/api/migrations.md: schema_name is "1-63 characters", table_name
// and object_name are each "1-255 characters". All three are optional —
// omitted means "no filter" — so only a present value is bounds-checked.
export function validateSimulationFilters(filters: MigrationSimulationRequest): SimulationFilterErrors {
  const errors: SimulationFilterErrors = {};
  if (filters.schema_name !== undefined && filters.schema_name.length > 63) {
    errors.schema_name = "Schema name must be ≤ 63 characters.";
  }
  if (filters.table_name !== undefined && filters.table_name.length > 255) {
    errors.table_name = "Table name must be ≤ 255 characters.";
  }
  if (filters.object_name !== undefined && filters.object_name.length > 255) {
    errors.object_name = "Object name must be ≤ 255 characters.";
  }
  return errors;
}

export function createSimulationPreviewState(
  options: SimulationPreviewOptions
): SimulationPreviewState {
  const initialFilters: MigrationSimulationRequest = { ...(options.initialFilters ?? {}) };
  let snapshot = $state<SimulationSnapshot>({
    connectionId: options.connectionId,
    seriesId: options.seriesId ?? null,
    filters: initialFilters,
    filterErrors: validateSimulationFilters(initialFilters),
    phase: { kind: "idle" },
    lastRun: null,
  });

  let inFlight = false;
  let controller: AbortController | null = null;
  let disposed = false;

  function setSeries(seriesId: string | null): void {
    if (disposed) return;
    if (snapshot.seriesId === seriesId) return;
    controller?.abort();
    controller = null;
    // A source change invalidates any prior result — the simulation was
    // for a different graph. `lastRun` clears so `stale` reads as false
    // for the fresh source (no results shown yet, nothing to compare).
    snapshot = {
      ...snapshot,
      seriesId,
      phase: { kind: "idle" },
      lastRun: null,
    };
  }

  function setFilters(patch: Partial<MigrationSimulationRequest>): void {
    if (disposed) return;
    // Merge, then strip nulls/empty strings so the request body stays lean
    // and `filtersEqual` doesn't false-positive on {schema_name: undefined}
    // vs {schema_name: ""}.
    const merged: MigrationSimulationRequest = { ...snapshot.filters };
    for (const [key, value] of Object.entries(patch)) {
      const k = key as keyof MigrationSimulationRequest;
      if (value === null || value === undefined || value === "") {
        delete merged[k];
      } else {
        (merged as Record<string, unknown>)[k] = value;
      }
    }
    snapshot = { ...snapshot, filters: merged, filterErrors: validateSimulationFilters(merged) };
  }

  async function run(): Promise<void> {
    if (disposed || inFlight) return;
    const seriesId = snapshot.seriesId;
    if (!seriesId) return;
    if (Object.keys(snapshot.filterErrors).length > 0) return;

    inFlight = true;
    controller?.abort();
    const local = new AbortController();
    controller = local;
    snapshot = { ...snapshot, phase: { kind: "running" } };

    const filtersAtStart: MigrationSimulationRequest = { ...snapshot.filters };
    try {
      const result = await options.fetch(
        snapshot.connectionId,
        seriesId,
        filtersAtStart,
        local.signal
      );
      if (disposed || local.signal.aborted) return;
      // Guard: the user may have flipped to a different series while the
      // request was in flight; dropping late responses avoids overwriting
      // the fresh idle state with a stale projection.
      if (snapshot.seriesId !== seriesId) return;

      if (result.ok) {
        snapshot = {
          ...snapshot,
          phase: { kind: "ready", data: result.data },
          lastRun: { seriesId, filters: filtersAtStart },
        };
        return;
      }
      snapshot = {
        ...snapshot,
        phase: { kind: "error", message: extractMessage(result), failure: result },
      };
    } catch (err) {
      if (local.signal.aborted) return;
      if (disposed) return;
      const failure = transportFailure(err);
      snapshot = {
        ...snapshot,
        phase: { kind: "error", message: extractMessage(failure), failure },
      };
      options.onError?.(err);
    } finally {
      inFlight = false;
    }
  }

  function reset(): void {
    if (disposed) return;
    controller?.abort();
    controller = null;
    snapshot = { ...snapshot, phase: { kind: "idle" }, lastRun: null };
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
    get canRun() {
      return (
        !inFlight && snapshot.seriesId !== null && Object.keys(snapshot.filterErrors).length === 0
      );
    },
    get stale() {
      const last = snapshot.lastRun;
      if (!last) return false;
      if (last.seriesId !== snapshot.seriesId) return true;
      return !filtersEqual(last.filters, snapshot.filters);
    },
    setSeries,
    setFilters,
    run,
    reset,
    dispose,
  };
}
