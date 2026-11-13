import type {
  ApiResult,
  ListMigrationsParams,
  MigrationApplyStatusResponse,
  MigrationConflictsResponse,
  MigrationResponse,
} from "#lib/api/types.ts";
import type { MigrationsApi } from "#lib/api/engine/migrations.ts";
import type {
  MigrationEventRefreshDispatcher,
  MigrationRefreshEvent,
  MigrationRefreshTarget,
} from "./event-refresh-dispatcher.svelte";

/**
 * Timeline row status used for gating actions per surface map § 4.7.9.
 *
 * `MigrationExecutionStatus` from the API doesn't carry `rolled_back` — the
 * derivation below folds it in from the `rolled_back_at` timestamp so the
 * action table maps 1:1 to what the doc surfaces on the wire.
 */
export type TimelineRowStatus =
  "pending" | "applied" | "failed" | "rolled_back" | "superseded" | "skipped";

export type TimelineRowAction =
  | "open_detail"
  | "apply"
  | "rollback"
  | "delete"
  | "export"
  | "open_conflict"
  | "split"
  | "request_approval";

/** Every action from § 4.7.9 mapped to the row statuses it's visible for. */
const ACTION_STATUS_MATRIX: Readonly<Record<TimelineRowAction, ReadonlySet<TimelineRowStatus>>> = {
  open_detail: new Set(["pending", "applied", "failed", "rolled_back", "superseded", "skipped"]),
  apply: new Set(["pending", "failed", "rolled_back"]),
  rollback: new Set(["applied"]),
  delete: new Set(["pending", "failed", "rolled_back"]),
  export: new Set(["pending", "applied", "failed", "rolled_back", "superseded", "skipped"]),
  open_conflict: new Set(["pending", "failed", "rolled_back"]),
  split: new Set(["pending", "failed", "rolled_back"]),
  request_approval: new Set(["pending", "failed", "rolled_back"]),
};

/**
 * Actions that mutate state and therefore respect read-only, archived-series,
 * apply-lock, and role gates (§ 4.7.9 "Additional gates").
 */
const MUTATING_ACTIONS: ReadonlySet<TimelineRowAction> = new Set([
  "apply",
  "rollback",
  "delete",
  "split",
  "request_approval",
]);

/**
 * Actions that are gated on the connection's live apply lease. Rollback +
 * Apply-all also freeze when any migration is applying (§ 4.7.9).
 */
const APPLY_LEASE_GATED: ReadonlySet<TimelineRowAction> = new Set(["apply", "rollback"]);

export type TimelineUserRole = "viewer" | "editor" | "admin" | "owner";

const ROLE_RANK: Readonly<Record<TimelineUserRole, number>> = {
  viewer: 0,
  editor: 1,
  admin: 2,
  owner: 3,
};

/**
 * Minimum role required to invoke each mutating action, per surface map § 1.1
 * (Role column) so the row menu hides admin-only actions from editors, editor-only
 * from viewers, etc. Non-mutating actions (open_detail, export) are viewer-safe.
 */
const ACTION_MIN_ROLE: Readonly<Record<TimelineRowAction, TimelineUserRole>> = {
  open_detail: "viewer",
  apply: "admin",
  rollback: "admin",
  delete: "editor",
  export: "viewer",
  open_conflict: "viewer",
  split: "editor",
  request_approval: "editor",
};

export interface TimelineActionGates {
  role: TimelineUserRole;
  isReadOnly: boolean;
  /** True while a baseline snapshot is still required for the connection. */
  baselineRequired: boolean;
  /** True while ANY migration on the connection is applying (drives Apply/Rollback disable). */
  applying: boolean;
}

export interface TimelineListFilters {
  applied?: boolean;
  tableName?: string | null;
  /** Client-side filter: rows are kept only when their `series_id` matches. */
  seriesId?: string | null;
  limit?: number;
  offset?: number;
}

/** Distinguishes the three empty states in surface map § 4.1.1 acceptance. */
export type TimelineEmptyKind = "no_migrations" | "filtered_empty" | "table_scoped_empty";

export interface TimelineActionDescriptor {
  action: TimelineRowAction;
  /** Visible in the row menu at all — hidden actions are omitted, not disabled. */
  visible: boolean;
  /**
   * Present but not clickable — the user sees why (`disabledReason`) rather
   * than the option disappearing.
   */
  disabled: boolean;
  disabledReason: string | null;
}

export type LoadStatus<T> =
  | { status: "idle" }
  | { status: "loading" }
  | { status: "loaded"; data: T }
  | { status: "error"; message: string; failureType: string | null };

export interface TimelineFetchers {
  list: (
    connectionId: string,
    params: ListMigrationsParams,
    signal: AbortSignal
  ) => Promise<ApiResult<MigrationResponse[]>>;
  conflicts: (
    connectionId: string,
    signal: AbortSignal
  ) => Promise<ApiResult<MigrationConflictsResponse>>;
  applyStatus: (
    connectionId: string,
    signal: AbortSignal
  ) => Promise<ApiResult<MigrationApplyStatusResponse>>;
  classifyFailure: (failure: Extract<ApiResult<unknown>, { ok: false }>) => string;
}

/**
 * Adapt a `MigrationsApi` instance to the fetcher shape the state module
 * consumes. Kept as a thin wrapper so tests bypass it entirely.
 */
export function createTimelineFetchersFromApi(api: MigrationsApi): TimelineFetchers {
  return {
    list: (connectionId, params) => api.list(connectionId, params),
    conflicts: (connectionId) => api.conflicts(connectionId),
    applyStatus: (connectionId) => api.applyStatus(connectionId),
    classifyFailure: (failure) => api.classifyFailure(failure),
  };
}

export interface TimelineStateOptions {
  connectionId: string;
  fetchers: TimelineFetchers;
  gates: TimelineActionGates;
  filters?: TimelineListFilters;
  /**
   * Optional event dispatcher. When provided, the state registers for the six
   * migration-scoped event kinds in surface map § 4.7.1 plus the baseline
   * `timeline` fall-through; each firing triggers `refresh()`.
   */
  eventDispatcher?: MigrationEventRefreshDispatcher;
  /**
   * Fires on `series_activated` / `_archived` / `_restored` events (§ 4.7.1
   * "series active filter refresh"). The refresh side-effect is already
   * covered by the `timeline` fall-through registration — this callback is
   * ONLY for pages that want to reconcile a client-side series filter (or
   * an active-series banner) with the new state. Kept as a distinct-purpose
   * subscription so the page doesn't have to double-register or peek at
   * unrelated event kinds.
   */
  onActiveSeriesChange?: (event: MigrationRefreshEvent) => void;
  /** Non-abort errors from fetches; aborted requests are silent by design. */
  onError?: (error: unknown) => void;
}

export interface TimelineSnapshot {
  connectionId: string;
  filters: TimelineListFilters;
  gates: TimelineActionGates;
  migrations: LoadStatus<MigrationResponse[]>;
  conflicts: LoadStatus<MigrationConflictsResponse>;
  applyStatus: LoadStatus<MigrationApplyStatusResponse>;
  /** Initial load in flight — pages render a skeleton. */
  loading: boolean;
  /** Post-initial refresh in flight — pages render a subtle indicator. */
  refreshing: boolean;
  /** Selected migration id for the detail slide-in; null when nothing is open. */
  selectedMigrationId: string | null;
  emptyKind: TimelineEmptyKind | null;
}

export interface TimelineState {
  readonly snapshot: TimelineSnapshot;
  /** Reload list + conflicts + apply-status. Refresh, not initial. */
  refresh(): void;
  /** Merge and reload with the given filter changes. */
  setFilters(next: Partial<TimelineListFilters>): void;
  setGates(next: Partial<TimelineActionGates>): void;
  selectMigration(migrationId: string | null): void;
  /** Compute the row action set for a given migration under the current gates. */
  actionsForRow(row: MigrationResponse): TimelineActionDescriptor[];
  /** Local mutation: replace an entry by id (e.g. after apply/rollback returns the updated row). */
  replaceMigration(row: MigrationResponse): void;
  /** Local mutation: remove an entry by id (e.g. after delete). */
  removeMigration(migrationId: string): void;
  /** Manual override for apply-status (e.g. from poller updates or event fan-out). */
  setApplyStatus(status: MigrationApplyStatusResponse): void;
  dispose(): void;
}

/**
 * Derive the surface-map status label from a migration row's response fields.
 *
 * The API's `execution_status` enum omits `rolled_back` — it appears only via
 * `rolled_back_at` or `derived_status`. We map both onto one label so the row
 * action matrix in § 4.7.9 works uniformly regardless of which channel filled it.
 */
export function timelineRowStatus(row: MigrationResponse): TimelineRowStatus {
  if (row.rolled_back_at) return "rolled_back";
  if (row.execution_status && row.execution_status !== "skipped") {
    return row.execution_status as TimelineRowStatus;
  }
  if (row.execution_status === "skipped") return "skipped";
  const derived = row.derived_status?.toLowerCase();
  if (derived === "rolled_back") return "rolled_back";
  if (derived === "superseded") return "superseded";
  if (derived === "failed") return "failed";
  if (derived === "applied") return "applied";
  if (row.applied) return "applied";
  if (row.error) return "failed";
  return "pending";
}

/**
 * True when a rollback is permanently forbidden for the row. Baseline records
 * expose no down-SQL, so the API returns `baseline_rollback_forbidden`; we
 * also treat a rolled-back baseline pattern (marker via `derived_status`) the
 * same way to avoid re-enabling the button after a first rollback attempt.
 *
 * Exported so the rollback confirmation modal (§ 4.3) applies the same rule
 * before it even opens — the "permanent lock" the surface map calls for lives
 * in one place instead of drifting between the row-action gate and the modal.
 */
export function isMigrationRollbackForbidden(row: MigrationResponse): boolean {
  if (row.generated_by === "restore") return true;
  const status = (row.status ?? "").toLowerCase();
  return status === "baseline" || status === "baseline_applied";
}

function readyForApproval(row: MigrationResponse, status: TimelineRowStatus): boolean {
  if (status === "pending") {
    return row.approval_status == null || row.approval_status === "not_required";
  }
  return status === "failed" || status === "rolled_back";
}

const IDLE: LoadStatus<never> = { status: "idle" };

function toParams(filters: TimelineListFilters): ListMigrationsParams {
  const params: ListMigrationsParams = {};
  if (filters.applied !== undefined) params.applied = filters.applied;
  if (filters.limit !== undefined) params.limit = clamp(filters.limit, 1, 500);
  if (filters.offset !== undefined) params.offset = Math.max(0, filters.offset);
  if (filters.tableName) params.table_name = filters.tableName;
  return params;
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function applyClientFilters(
  rows: MigrationResponse[],
  filters: TimelineListFilters
): MigrationResponse[] {
  if (!filters.seriesId) return rows;
  return rows.filter((row) => row.series_id === filters.seriesId);
}

function classifyEmpty(
  raw: MigrationResponse[],
  visible: MigrationResponse[],
  filters: TimelineListFilters
): TimelineEmptyKind | null {
  if (visible.length > 0) return null;
  if (filters.tableName) return "table_scoped_empty";
  if (filters.seriesId || filters.applied !== undefined) return "filtered_empty";
  return raw.length === 0 ? "no_migrations" : "filtered_empty";
}

/**
 * Timeline list + selection + local mutation state for surface map § 4.1.1 and § 6.
 *
 * Responsibilities:
 * - Load list + conflicts + apply-status on mount and on refresh; distinguish
 *   the initial skeleton state (`loading`) from background refreshes (`refreshing`).
 * - Fan-out realtime events through the injected event-refresh-dispatcher for
 *   the six migration-scoped kinds named in § 4.7.1; the baseline `timeline`
 *   fall-through catches any unknown kind carrying a matching `connection_id`.
 * - Local mutation helpers so callers can splice apply/rollback/delete results
 *   into the row list without a full refetch — the next refresh reconciles.
 * - Row action derivation per § 4.7.9 with every gate (archived series,
 *   read-only, role, apply lease, baseline).
 * - Abort discipline: every list/conflicts/apply-status call carries an
 *   AbortController scoped to a generation counter; late responses on a stale
 *   generation drop themselves silently.
 */
export function createMigrationTimelineState(options: TimelineStateOptions): TimelineState {
  const initialFilters: TimelineListFilters = { ...(options.filters ?? {}) };
  let snapshot = $state<TimelineSnapshot>({
    connectionId: options.connectionId,
    filters: initialFilters,
    gates: { ...options.gates },
    migrations: IDLE,
    conflicts: IDLE,
    applyStatus: IDLE,
    loading: false,
    refreshing: false,
    selectedMigrationId: null,
    emptyKind: null,
  });

  // Raw list holds pre-client-filter rows; visible rows on the snapshot are the
  // filtered projection. Kept off the snapshot so client-side filter changes
  // reproject without a round trip.
  let rawMigrations: MigrationResponse[] = [];

  let generation = 0;
  let listController: AbortController | null = null;
  let conflictsController: AbortController | null = null;
  let applyStatusController: AbortController | null = null;
  let disposed = false;

  const unsubscribers: Array<() => void> = [];
  if (options.eventDispatcher) {
    const targets: MigrationRefreshTarget[] = [
      "timeline",
      "timeline_row",
      "schema_epoch",
      "conflicts",
      "apply_status",
    ];
    for (const target of targets) {
      unsubscribers.push(
        options.eventDispatcher.register({
          target,
          connectionId: options.connectionId,
          handler: handleRefreshEvent,
        })
      );
    }
    // Distinct-purpose subscription: only reconciles the client-side series
    // filter and fires the caller's optional callback, never a duplicate
    // `refresh()`. The `timeline` handler above already covers the data
    // refetch for these event kinds via the § 4.7.1 baseline rule — this one
    // exists so the timeline stops showing rows for the former active series
    // (and pages can reconcile an active-series banner) without peeking at
    // unrelated event kinds.
    unsubscribers.push(
      options.eventDispatcher.register({
        target: "series_active_filter",
        connectionId: options.connectionId,
        handler: handleActiveSeriesEvent,
      })
    );
  }

  function abortAll(): void {
    listController?.abort();
    listController = null;
    conflictsController?.abort();
    conflictsController = null;
    applyStatusController?.abort();
    applyStatusController = null;
  }

  function reproject(): void {
    const visible = applyClientFilters(rawMigrations, snapshot.filters);
    snapshot = {
      ...snapshot,
      migrations: { status: "loaded", data: visible },
      emptyKind: classifyEmpty(rawMigrations, visible, snapshot.filters),
    };
  }

  function extractMessage(failure: Extract<ApiResult<unknown>, { ok: false }>): string {
    const detail = failure.error.detail;
    if (typeof detail === "string") return detail;
    if (detail && typeof detail === "object" && !Array.isArray(detail) && "message" in detail) {
      const m = (detail as { message?: unknown }).message;
      if (typeof m === "string") return m;
    }
    return failure.error.error;
  }

  async function loadList(isInitial: boolean): Promise<void> {
    listController?.abort();
    const controller = new AbortController();
    listController = controller;
    const genAtStart = generation;
    try {
      const result = await options.fetchers.list(
        snapshot.connectionId,
        toParams(snapshot.filters),
        controller.signal
      );
      if (disposed || genAtStart !== generation) return;
      if (result.ok) {
        rawMigrations = result.data;
        reproject();
      } else {
        const failureType = options.fetchers.classifyFailure(result);
        snapshot = {
          ...snapshot,
          migrations: { status: "error", message: extractMessage(result), failureType },
          emptyKind: null,
        };
      }
    } catch (err) {
      if (controller.signal.aborted) return;
      if (disposed || genAtStart !== generation) return;
      snapshot = {
        ...snapshot,
        migrations: {
          status: "error",
          message: err instanceof Error ? err.message : "Network error",
          failureType: null,
        },
        emptyKind: null,
      };
      options.onError?.(err);
    } finally {
      if (listController === controller) listController = null;
      // Only clear the initial-load flag when this was the initial call — a
      // parallel refresh in flight keeps `refreshing` true until it settles.
      if (isInitial && genAtStart === generation) {
        snapshot = { ...snapshot, loading: false };
      }
    }
  }

  async function loadConflicts(): Promise<void> {
    conflictsController?.abort();
    const controller = new AbortController();
    conflictsController = controller;
    const genAtStart = generation;
    try {
      const result = await options.fetchers.conflicts(snapshot.connectionId, controller.signal);
      if (disposed || genAtStart !== generation) return;
      if (result.ok) {
        snapshot = { ...snapshot, conflicts: { status: "loaded", data: result.data } };
      } else {
        const failureType = options.fetchers.classifyFailure(result);
        snapshot = {
          ...snapshot,
          conflicts: { status: "error", message: extractMessage(result), failureType },
        };
      }
    } catch (err) {
      if (controller.signal.aborted) return;
      if (disposed || genAtStart !== generation) return;
      snapshot = {
        ...snapshot,
        conflicts: {
          status: "error",
          message: err instanceof Error ? err.message : "Network error",
          failureType: null,
        },
      };
      options.onError?.(err);
    } finally {
      if (conflictsController === controller) conflictsController = null;
    }
  }

  async function loadApplyStatus(): Promise<void> {
    applyStatusController?.abort();
    const controller = new AbortController();
    applyStatusController = controller;
    const genAtStart = generation;
    try {
      const result = await options.fetchers.applyStatus(snapshot.connectionId, controller.signal);
      if (disposed || genAtStart !== generation) return;
      if (result.ok) {
        snapshot = {
          ...snapshot,
          applyStatus: { status: "loaded", data: result.data },
          gates: { ...snapshot.gates, applying: result.data.applying },
        };
      } else {
        const failureType = options.fetchers.classifyFailure(result);
        snapshot = {
          ...snapshot,
          applyStatus: { status: "error", message: extractMessage(result), failureType },
        };
      }
    } catch (err) {
      if (controller.signal.aborted) return;
      if (disposed || genAtStart !== generation) return;
      snapshot = {
        ...snapshot,
        applyStatus: {
          status: "error",
          message: err instanceof Error ? err.message : "Network error",
          failureType: null,
        },
      };
      options.onError?.(err);
    } finally {
      if (applyStatusController === controller) applyStatusController = null;
    }
  }

  function triggerLoad(isInitial: boolean): void {
    if (disposed) return;
    generation++;
    if (isInitial) {
      snapshot = {
        ...snapshot,
        loading: true,
        migrations: { status: "loading" },
        conflicts: { status: "loading" },
        applyStatus: { status: "loading" },
      };
    } else {
      snapshot = { ...snapshot, refreshing: true };
    }
    // Fire all three in parallel; each maintains its own controller and
    // generation guard, so a late one can't clobber a fresh state.
    void Promise.allSettled([loadList(isInitial), loadConflicts(), loadApplyStatus()]).then(() => {
      if (disposed) return;
      snapshot = { ...snapshot, refreshing: false };
    });
  }

  function handleRefreshEvent(_event: MigrationRefreshEvent): void {
    // The dispatcher already debounces per registration; every fire is a
    // refresh trigger. § 4.7.1 baseline rule: any connection-scoped event
    // triggers at minimum a timeline refresh.
    triggerLoad(false);
  }

  function handleActiveSeriesEvent(event: MigrationRefreshEvent): void {
    // A `series_active_filter` firing means the workspace's active series
    // just changed; if the timeline is currently client-filtered to the
    // former active series, that filter is now pointing at a series that is
    // no longer the write target. Clear it so the user isn't left staring
    // at rows for a branch they didn't switch to. Server-affecting filters
    // aren't touched — the caller may have deliberately scoped by `applied`
    // or `tableName`, and those are orthogonal to active-series identity.
    if (snapshot.filters.seriesId !== undefined && snapshot.filters.seriesId !== null) {
      snapshot = { ...snapshot, filters: { ...snapshot.filters, seriesId: null } };
      reproject();
    }
    options.onActiveSeriesChange?.(event);
  }

  function actionsForRow(row: MigrationResponse): TimelineActionDescriptor[] {
    const status = timelineRowStatus(row);
    const rowIsBaselineForbidden = isMigrationRollbackForbidden(row);
    const rowIsArchivedSeries = row.is_archived_series === true;

    return (Object.keys(ACTION_STATUS_MATRIX) as TimelineRowAction[]).map((action) => {
      const statusAllowed = ACTION_STATUS_MATRIX[action].has(status);
      if (!statusAllowed) {
        return { action, visible: false, disabled: false, disabledReason: null };
      }

      // Role gate: hide (not disable) actions the user's role can't invoke —
      // surface map § 4.7.9 "insufficient role hides actions the role cannot invoke".
      const minRole = ACTION_MIN_ROLE[action];
      if (ROLE_RANK[snapshot.gates.role] < ROLE_RANK[minRole]) {
        return { action, visible: false, disabled: false, disabledReason: null };
      }

      // open_conflict is visible only when the row actually has a conflict —
      // otherwise there's nothing to open.
      if (action === "open_conflict" && row.has_conflict !== true) {
        return { action, visible: false, disabled: false, disabledReason: null };
      }

      // request_approval refinement from § 4.7.9: only when approval is not
      // already tracked (null / not_required) for pending; failed/rolled_back
      // stay allowed regardless of the current approval status.
      if (action === "request_approval" && !readyForApproval(row, status)) {
        return { action, visible: false, disabled: false, disabledReason: null };
      }

      // The remaining gates keep the action visible but disable with reason.
      if (MUTATING_ACTIONS.has(action)) {
        if (snapshot.gates.baselineRequired) {
          return {
            action,
            visible: true,
            disabled: true,
            disabledReason: "Baseline required before any migration action.",
          };
        }
        if (snapshot.gates.isReadOnly) {
          return {
            action,
            visible: true,
            disabled: true,
            disabledReason: "Read-only connection.",
          };
        }
        if (rowIsArchivedSeries) {
          return {
            action,
            visible: true,
            disabled: true,
            disabledReason: "Series is archived.",
          };
        }
      }

      if (action === "rollback" && rowIsBaselineForbidden) {
        return {
          action,
          visible: true,
          disabled: true,
          disabledReason: "Baseline rollback forbidden.",
        };
      }

      if (APPLY_LEASE_GATED.has(action) && snapshot.gates.applying) {
        return {
          action,
          visible: true,
          disabled: true,
          disabledReason: "Another migration is applying on this connection.",
        };
      }

      return { action, visible: true, disabled: false, disabledReason: null };
    });
  }

  function selectMigration(migrationId: string | null): void {
    if (disposed) return;
    if (snapshot.selectedMigrationId === migrationId) return;
    snapshot = { ...snapshot, selectedMigrationId: migrationId };
  }

  function replaceMigration(row: MigrationResponse): void {
    if (disposed) return;
    const idx = rawMigrations.findIndex((m) => m.id === row.id);
    if (idx === -1) return;
    rawMigrations = [...rawMigrations.slice(0, idx), row, ...rawMigrations.slice(idx + 1)];
    reproject();
  }

  function removeMigration(migrationId: string): void {
    if (disposed) return;
    const before = rawMigrations.length;
    rawMigrations = rawMigrations.filter((m) => m.id !== migrationId);
    if (rawMigrations.length === before) return;
    reproject();
    if (snapshot.selectedMigrationId === migrationId) {
      snapshot = { ...snapshot, selectedMigrationId: null };
    }
  }

  function setApplyStatus(status: MigrationApplyStatusResponse): void {
    if (disposed) return;
    const wasApplying = snapshot.gates.applying;
    snapshot = {
      ...snapshot,
      applyStatus: { status: "loaded", data: status },
      gates: { ...snapshot.gates, applying: status.applying },
    };
    // GET /apply-status doc: "When `applying` transitions to false, refetch
    // the migration list." Catches poller-observed flips (typically the tail
    // of a cross-session apply) that the WS event dispatcher may miss or
    // deliver out of order. A false→false idle poll or the initial load
    // (wasApplying starts false) never fires this.
    if (wasApplying === true && status.applying === false) {
      triggerLoad(false);
    }
  }

  function setFilters(next: Partial<TimelineListFilters>): void {
    if (disposed) return;
    snapshot = { ...snapshot, filters: { ...snapshot.filters, ...next } };
    // Only server-affecting keys need a refetch; a series-only change reprojects.
    const serverAffecting: (keyof TimelineListFilters)[] = [
      "applied",
      "tableName",
      "limit",
      "offset",
    ];
    if (serverAffecting.some((key) => key in next)) {
      triggerLoad(false);
    } else {
      reproject();
    }
  }

  function setGates(next: Partial<TimelineActionGates>): void {
    if (disposed) return;
    snapshot = { ...snapshot, gates: { ...snapshot.gates, ...next } };
  }

  function refresh(): void {
    triggerLoad(false);
  }

  function dispose(): void {
    if (disposed) return;
    disposed = true;
    generation++;
    abortAll();
    for (const unsubscribe of unsubscribers) unsubscribe();
    unsubscribers.length = 0;
  }

  // Kick off the initial load synchronously so the page renders skeleton on
  // its first paint without waiting for a $effect.
  triggerLoad(true);

  return {
    get snapshot() {
      return snapshot;
    },
    refresh,
    setFilters,
    setGates,
    selectMigration,
    actionsForRow,
    replaceMigration,
    removeMigration,
    setApplyStatus,
    dispose,
  };
}
