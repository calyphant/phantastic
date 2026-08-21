import type {
  ApiResult,
  MigrationEnvironmentListResponse,
  MigrationEnvironmentResponse,
  MigrationPromotionApplyRequest,
  MigrationPromotionBundleResponse,
  MigrationPromotionDriftCheckRequest,
  MigrationPromotionImportRequest,
  MigrationPromotionRunRequest,
  MigrationPromotionRunResponse,
} from "$lib/api/types";
import type { MigrationsApi } from "$lib/api/engine/migrations";
import type {
  MigrationEventRefreshDispatcher,
  MigrationRefreshEvent,
} from "./event-refresh-dispatcher.svelte";

export type LoadStatus<T> =
  | { status: "idle" }
  | { status: "loading" }
  | { status: "loaded"; data: T }
  | { status: "error"; message: string; failureType: string | null };

export type MutationStatus =
  | { status: "idle" }
  | { status: "pending" }
  | { status: "error"; message: string; failureType: string | null };

/**
 * Wizard step derived from the run's server status; each step maps to the
 * next action the admin can take. The five steps mirror the API's four
 * transitions (create → drift → import → apply) plus a terminal state so
 * the UI can distinguish "run is done" from "no run yet". Cancelled and
 * failed both land at `terminal` — the wizard is over regardless of which
 * side of the fence the run stopped on.
 */
export type PromotionWizardStep =
  | "create"
  | "drift_check"
  | "import"
  | "apply"
  | "terminal";

/**
 * Server-observed statuses seen on `PromotionRunResponse.status`. The API
 * doc names `created`, `drift_checking`, `ready`, `blocked`, `importing`,
 * `imported`, `applying`, `applied`, `cancelled`; we also track `failed`
 * defensively for the apply path (409 with a governance block leaves the
 * run in an unhappy state). Unknown strings fall through to `terminal` so
 * the wizard doesn't lock up if the backend adds a new status.
 */
export type PromotionRunPhase =
  | "created"
  | "drift_checking"
  | "ready"
  | "blocked"
  | "importing"
  | "imported"
  | "applying"
  | "applied"
  | "cancelled"
  | "failed";

const TRANSIENT_PHASES: ReadonlySet<PromotionRunPhase> = new Set([
  "drift_checking",
  "importing",
  "applying",
]);

const FINAL_PHASES: ReadonlySet<PromotionRunPhase> = new Set([
  "applied",
  "cancelled",
  "failed",
]);

export interface PromotionFetchers {
  listEnvironments: (signal: AbortSignal) => Promise<ApiResult<MigrationEnvironmentListResponse>>;
  createPromotionRun: (
    sourceConnectionId: string,
    seriesId: string,
    body: MigrationPromotionRunRequest
  ) => Promise<ApiResult<MigrationPromotionRunResponse>>;
  getPromotionRun: (
    promotionRunId: string,
    signal: AbortSignal
  ) => Promise<ApiResult<MigrationPromotionRunResponse>>;
  runDriftCheck: (
    promotionRunId: string,
    body: MigrationPromotionDriftCheckRequest
  ) => Promise<ApiResult<MigrationPromotionRunResponse>>;
  importPromotionRun: (
    promotionRunId: string,
    body: MigrationPromotionImportRequest
  ) => Promise<ApiResult<MigrationPromotionRunResponse>>;
  applyPromotionRun: (
    promotionRunId: string,
    body: MigrationPromotionApplyRequest
  ) => Promise<ApiResult<MigrationPromotionRunResponse>>;
  cancelPromotionRun: (
    promotionRunId: string
  ) => Promise<ApiResult<MigrationPromotionRunResponse>>;
  getPromotionBundle: (
    promotionRunId: string,
    signal: AbortSignal
  ) => Promise<ApiResult<MigrationPromotionBundleResponse>>;
  classifyFailure: (failure: Extract<ApiResult<unknown>, { ok: false }>) => string;
}

/**
 * Wire a `MigrationsApi` instance into the fetcher shape the state module
 * consumes. The state module never sees the full API surface — only the
 * routes it drives — so tests can construct fetchers without stubbing
 * unrelated calls, and the module can be reused in test harnesses without
 * a live API client.
 */
export function createPromotionFetchersFromApi(api: MigrationsApi): PromotionFetchers {
  return {
    listEnvironments: () => api.listEnvironments(),
    createPromotionRun: (sourceConnectionId, seriesId, body) =>
      api.createPromotionRun(sourceConnectionId, seriesId, body),
    getPromotionRun: (promotionRunId) => api.getPromotionRun(promotionRunId),
    runDriftCheck: (promotionRunId, body) => api.runDriftCheck(promotionRunId, body),
    importPromotionRun: (promotionRunId, body) => api.importPromotionRun(promotionRunId, body),
    applyPromotionRun: (promotionRunId, body) => api.applyPromotionRun(promotionRunId, body),
    cancelPromotionRun: (promotionRunId) => api.cancelPromotionRun(promotionRunId),
    getPromotionBundle: (promotionRunId) => api.getPromotionBundle(promotionRunId),
    classifyFailure: (failure) => api.classifyFailure(failure),
  };
}

export interface PromotionStateOptions {
  workspaceId: string;
  fetchers: PromotionFetchers;
  /**
   * Optional event dispatcher. When provided, the state registers for the
   * connection-scoped `timeline` fall-through so any peer-session activity
   * touching the source/target connection re-hydrates the environments
   * list — promotion has no dedicated event kind today, so this is the
   * only signal we get for outside-session mutations.
   */
  eventDispatcher?: MigrationEventRefreshDispatcher;
  /** Connection ids to subscribe under. Typically source + target of the active run. */
  eventConnectionIds?: string[];
  /**
   * Poll interval while the run is in a transient phase (drift_checking,
   * importing, applying). The API is polled directly — there's no realtime
   * event today, so the poll rate is the only signal for phase transitions.
   * Defaults to 2s.
   */
  pollIntervalMs?: number;
  /** Optional scheduler for tests. */
  scheduler?: {
    setTimeout: (fn: () => void, ms: number) => unknown;
    clearTimeout: (handle: unknown) => void;
  };
  onError?: (error: unknown) => void;
}

export interface PromotionSnapshot {
  workspaceId: string;
  environments: LoadStatus<MigrationEnvironmentResponse[]>;
  /** Currently-focused run in the hub (wizard target). Null when the wizard is on step 1. */
  activeRun: MigrationPromotionRunResponse | null;
  /** Load status for the active run — separate from `activeRun` so a refresh doesn't null the last-known value. */
  runStatus: LoadStatus<MigrationPromotionRunResponse>;
  /** Bundle load state for the active run; `null` key means "not requested". */
  bundle: LoadStatus<MigrationPromotionBundleResponse>;
  /** Lifecycle mutation status — surfaced inline by the wizard step's action button. */
  create: MutationStatus;
  driftCheck: MutationStatus;
  import: MutationStatus;
  apply: MutationStatus;
  cancel: MutationStatus;
  /**
   * True while the poller has an interval pending. The wizard uses this to
   * show "Checking…" on the transient step instead of an idle label.
   */
  polling: boolean;
}

export interface PromotionState {
  readonly snapshot: PromotionSnapshot;
  /** Force-refresh environments (mutation modals call this after create/edit success). */
  refreshEnvironments(): void;
  /** Splice an environment into the local list after a create/edit. */
  replaceEnvironment(row: MigrationEnvironmentResponse): void;
  removeEnvironment(environmentId: string): void;
  /** Adopt a run as the wizard's active target (from list, deep-link, or fresh create). */
  setActiveRun(run: MigrationPromotionRunResponse | null): void;
  /** Force-refresh the active run (used after a mutation resolves; poller also calls). */
  refreshActiveRun(): void;
  /** Lazily load the bundle for the active run. */
  loadBundle(): void;
  clearBundle(): void;
  /**
   * Lifecycle actions. Each returns the resolved API result so the caller
   * (a modal or wizard button) can branch on failureType for blockers or
   * transition on success without re-reading the snapshot.
   */
  createRun(
    sourceConnectionId: string,
    seriesId: string,
    body: MigrationPromotionRunRequest
  ): Promise<ApiResult<MigrationPromotionRunResponse>>;
  driftCheck(
    body?: MigrationPromotionDriftCheckRequest
  ): Promise<ApiResult<MigrationPromotionRunResponse> | null>;
  importRun(
    body?: MigrationPromotionImportRequest
  ): Promise<ApiResult<MigrationPromotionRunResponse> | null>;
  applyRun(
    body?: MigrationPromotionApplyRequest
  ): Promise<ApiResult<MigrationPromotionRunResponse> | null>;
  cancelRun(): Promise<ApiResult<MigrationPromotionRunResponse> | null>;
  /** Current wizard step derived from the run phase; convenience wrapper for the page. */
  currentStep(): PromotionWizardStep;
  dispose(): void;
}

const IDLE: LoadStatus<never> = { status: "idle" };
const IDLE_MUTATION: MutationStatus = { status: "idle" };

function extractMessage(failure: Extract<ApiResult<unknown>, { ok: false }>): string {
  const detail = failure.error.detail;
  if (typeof detail === "string") return detail;
  if (detail && typeof detail === "object" && !Array.isArray(detail) && "message" in detail) {
    const m = (detail as { message?: unknown }).message;
    if (typeof m === "string") return m;
  }
  return failure.error.error;
}

function phaseOf(run: MigrationPromotionRunResponse | null): PromotionRunPhase | null {
  if (!run) return null;
  return run.status as PromotionRunPhase;
}

/**
 * Environments + active promotion run + wizard step state + drift/import/
 * apply lifecycle for surface map § 4.1.9 and § 6.
 *
 * Responsibilities:
 * - Load `listEnvironments` on mount; the environments list is workspace-
 *   scoped so a single load covers the whole hub. Mutation modals call
 *   `refreshEnvironments` / `replaceEnvironment` / `removeEnvironment` on
 *   success — no separate poller because there is no realtime event for
 *   environments today.
 * - Track a single active promotion run at a time (the hub's wizard is
 *   single-focus). `setActiveRun` adopts a run whether it was just created
 *   here or resumed from an existing id (deep-link). Clearing to null
 *   returns the wizard to step 1.
 * - Poll the active run while its phase is transient (drift_checking,
 *   importing, applying) — the API doc exposes no realtime kind for
 *   promotion progress, so the poller is the only signal for backend
 *   worker progress. On any non-transient phase the poll interval is torn
 *   down; user-triggered mutations resume it as their next transition
 *   fires.
 * - Bundle load is lazy — the payload is potentially large and only the
 *   bundle viewer needs it. `loadBundle` fetches under the active run's
 *   id; changing runs clears the bundle so the viewer never shows a
 *   payload from a different run.
 * - Every mutation carries its own MutationStatus so the wizard can show
 *   per-step pending / error state without conflating with the read
 *   loop's LoadStatus.
 * - Abort discipline via a generation counter: late responses on a stale
 *   generation drop silently. Changing the active run or disposing the
 *   store cancels every in-flight read.
 * - When an event dispatcher and connection ids are provided, the store
 *   registers for connection-scoped `timeline` events for source and
 *   target — the API's fall-through for peer-session activity that lacks
 *   a dedicated promotion event kind. Any such event re-hydrates
 *   environments (cheap and workspace-scoped) plus the active run.
 */
export function createMigrationPromotionState(options: PromotionStateOptions): PromotionState {
  const pollIntervalMs = options.pollIntervalMs ?? 2000;
  const scheduler = options.scheduler ?? {
    setTimeout: (fn: () => void, ms: number) => globalThis.setTimeout(fn, ms),
    clearTimeout: (handle: unknown) =>
      globalThis.clearTimeout(handle as ReturnType<typeof setTimeout>),
  };

  let snapshot = $state<PromotionSnapshot>({
    workspaceId: options.workspaceId,
    environments: IDLE,
    activeRun: null,
    runStatus: IDLE,
    bundle: IDLE,
    create: IDLE_MUTATION,
    driftCheck: IDLE_MUTATION,
    import: IDLE_MUTATION,
    apply: IDLE_MUTATION,
    cancel: IDLE_MUTATION,
    polling: false,
  });

  let generation = 0;
  let envController: AbortController | null = null;
  let runController: AbortController | null = null;
  let bundleController: AbortController | null = null;
  let pollHandle: unknown | null = null;
  let disposed = false;

  const unsubscribers: Array<() => void> = [];
  if (options.eventDispatcher) {
    for (const cid of options.eventConnectionIds ?? []) {
      unsubscribers.push(
        options.eventDispatcher.register({
          target: "timeline",
          connectionId: cid,
          handler: handleRefreshEvent,
        })
      );
    }
  }

  function toEnvironmentList(
    raw: MigrationEnvironmentListResponse
  ): MigrationEnvironmentResponse[] {
    // The doc guarantees pre-sorted by (promotion_order, name) so we render
    // the response order verbatim — a client-side sort would only re-work
    // what the backend has already ordered and drift on subsequent changes.
    return raw.items;
  }

  async function loadEnvironments(isInitial: boolean): Promise<void> {
    envController?.abort();
    const controller = new AbortController();
    envController = controller;
    const genAtStart = generation;
    if (isInitial) {
      snapshot = { ...snapshot, environments: { status: "loading" } };
    }
    try {
      const result = await options.fetchers.listEnvironments(controller.signal);
      if (disposed || genAtStart !== generation) return;
      if (result.ok) {
        snapshot = {
          ...snapshot,
          environments: { status: "loaded", data: toEnvironmentList(result.data) },
        };
      } else {
        const failureType = options.fetchers.classifyFailure(result);
        snapshot = {
          ...snapshot,
          environments: {
            status: "error",
            message: extractMessage(result),
            failureType,
          },
        };
      }
    } catch (err) {
      if (controller.signal.aborted) return;
      if (disposed || genAtStart !== generation) return;
      snapshot = {
        ...snapshot,
        environments: {
          status: "error",
          message: err instanceof Error ? err.message : "Network error",
          failureType: null,
        },
      };
      options.onError?.(err);
    } finally {
      if (envController === controller) envController = null;
    }
  }

  async function loadActiveRun(): Promise<void> {
    const run = snapshot.activeRun;
    if (!run) return;
    runController?.abort();
    const controller = new AbortController();
    runController = controller;
    const genAtStart = generation;
    const targetId = run.id;
    try {
      const result = await options.fetchers.getPromotionRun(targetId, controller.signal);
      if (disposed || genAtStart !== generation) return;
      // Guard against a stale response landing after the user switched runs.
      if (snapshot.activeRun?.id !== targetId) return;
      if (result.ok) {
        snapshot = {
          ...snapshot,
          activeRun: result.data,
          runStatus: { status: "loaded", data: result.data },
        };
        maybeReschedulePoll();
      } else {
        const failureType = options.fetchers.classifyFailure(result);
        snapshot = {
          ...snapshot,
          runStatus: {
            status: "error",
            message: extractMessage(result),
            failureType,
          },
        };
        // Stop polling on any error — the poller re-arms on the next
        // successful load (or on a user-triggered mutation).
        stopPoll();
      }
    } catch (err) {
      if (controller.signal.aborted) return;
      if (disposed || genAtStart !== generation) return;
      if (snapshot.activeRun?.id !== targetId) return;
      snapshot = {
        ...snapshot,
        runStatus: {
          status: "error",
          message: err instanceof Error ? err.message : "Network error",
          failureType: null,
        },
      };
      stopPoll();
      options.onError?.(err);
    } finally {
      if (runController === controller) runController = null;
    }
  }

  function maybeReschedulePoll(): void {
    const phase = phaseOf(snapshot.activeRun);
    if (phase && TRANSIENT_PHASES.has(phase)) {
      startPoll();
    } else {
      stopPoll();
    }
  }

  function startPoll(): void {
    if (disposed) return;
    if (pollHandle !== null) return;
    snapshot = { ...snapshot, polling: true };
    pollHandle = scheduler.setTimeout(pollTick, pollIntervalMs);
  }

  function stopPoll(): void {
    if (pollHandle !== null) {
      scheduler.clearTimeout(pollHandle);
      pollHandle = null;
    }
    if (snapshot.polling) {
      snapshot = { ...snapshot, polling: false };
    }
  }

  function pollTick(): void {
    pollHandle = null;
    if (disposed) return;
    const phase = phaseOf(snapshot.activeRun);
    if (!phase || !TRANSIENT_PHASES.has(phase)) {
      snapshot = { ...snapshot, polling: false };
      return;
    }
    void loadActiveRun();
  }

  async function loadBundleImpl(): Promise<void> {
    const run = snapshot.activeRun;
    if (!run) {
      snapshot = { ...snapshot, bundle: IDLE };
      return;
    }
    bundleController?.abort();
    const controller = new AbortController();
    bundleController = controller;
    const genAtStart = generation;
    const targetId = run.id;
    snapshot = { ...snapshot, bundle: { status: "loading" } };
    try {
      const result = await options.fetchers.getPromotionBundle(targetId, controller.signal);
      if (disposed || genAtStart !== generation) return;
      if (snapshot.activeRun?.id !== targetId) return;
      if (result.ok) {
        snapshot = { ...snapshot, bundle: { status: "loaded", data: result.data } };
      } else {
        const failureType = options.fetchers.classifyFailure(result);
        snapshot = {
          ...snapshot,
          bundle: {
            status: "error",
            message: extractMessage(result),
            failureType,
          },
        };
      }
    } catch (err) {
      if (controller.signal.aborted) return;
      if (disposed || genAtStart !== generation) return;
      if (snapshot.activeRun?.id !== targetId) return;
      snapshot = {
        ...snapshot,
        bundle: {
          status: "error",
          message: err instanceof Error ? err.message : "Network error",
          failureType: null,
        },
      };
      options.onError?.(err);
    } finally {
      if (bundleController === controller) bundleController = null;
    }
  }

  function classify(result: Extract<ApiResult<unknown>, { ok: false }>): {
    message: string;
    failureType: string | null;
  } {
    return {
      message: extractMessage(result),
      failureType: options.fetchers.classifyFailure(result),
    };
  }

  async function createRun(
    sourceConnectionId: string,
    seriesId: string,
    body: MigrationPromotionRunRequest
  ): Promise<ApiResult<MigrationPromotionRunResponse>> {
    snapshot = { ...snapshot, create: { status: "pending" } };
    const result = await options.fetchers.createPromotionRun(sourceConnectionId, seriesId, body);
    if (disposed) return result;
    if (result.ok) {
      snapshot = {
        ...snapshot,
        create: IDLE_MUTATION,
        activeRun: result.data,
        runStatus: { status: "loaded", data: result.data },
        bundle: IDLE,
      };
      maybeReschedulePoll();
    } else {
      const { message, failureType } = classify(result);
      snapshot = { ...snapshot, create: { status: "error", message, failureType } };
    }
    return result;
  }

  async function driftCheck(
    body: MigrationPromotionDriftCheckRequest = {}
  ): Promise<ApiResult<MigrationPromotionRunResponse> | null> {
    const run = snapshot.activeRun;
    if (!run) return null;
    snapshot = { ...snapshot, driftCheck: { status: "pending" } };
    const targetId = run.id;
    const result = await options.fetchers.runDriftCheck(targetId, body);
    if (disposed) return result;
    if (snapshot.activeRun?.id !== targetId) return result;
    if (result.ok) {
      snapshot = {
        ...snapshot,
        driftCheck: IDLE_MUTATION,
        activeRun: result.data,
        runStatus: { status: "loaded", data: result.data },
      };
      maybeReschedulePoll();
    } else {
      const { message, failureType } = classify(result);
      snapshot = { ...snapshot, driftCheck: { status: "error", message, failureType } };
    }
    return result;
  }

  async function importRun(
    body: MigrationPromotionImportRequest = {}
  ): Promise<ApiResult<MigrationPromotionRunResponse> | null> {
    const run = snapshot.activeRun;
    if (!run) return null;
    snapshot = { ...snapshot, import: { status: "pending" } };
    const targetId = run.id;
    const result = await options.fetchers.importPromotionRun(targetId, body);
    if (disposed) return result;
    if (snapshot.activeRun?.id !== targetId) return result;
    if (result.ok) {
      snapshot = {
        ...snapshot,
        import: IDLE_MUTATION,
        activeRun: result.data,
        runStatus: { status: "loaded", data: result.data },
      };
      maybeReschedulePoll();
    } else {
      const { message, failureType } = classify(result);
      snapshot = { ...snapshot, import: { status: "error", message, failureType } };
    }
    return result;
  }

  async function applyRun(
    body: MigrationPromotionApplyRequest = {}
  ): Promise<ApiResult<MigrationPromotionRunResponse> | null> {
    const run = snapshot.activeRun;
    if (!run) return null;
    snapshot = { ...snapshot, apply: { status: "pending" } };
    const targetId = run.id;
    const result = await options.fetchers.applyPromotionRun(targetId, body);
    if (disposed) return result;
    if (snapshot.activeRun?.id !== targetId) return result;
    if (result.ok) {
      snapshot = {
        ...snapshot,
        apply: IDLE_MUTATION,
        activeRun: result.data,
        runStatus: { status: "loaded", data: result.data },
      };
      maybeReschedulePoll();
    } else {
      const { message, failureType } = classify(result);
      snapshot = { ...snapshot, apply: { status: "error", message, failureType } };
    }
    return result;
  }

  async function cancelRun(): Promise<ApiResult<MigrationPromotionRunResponse> | null> {
    const run = snapshot.activeRun;
    if (!run) return null;
    snapshot = { ...snapshot, cancel: { status: "pending" } };
    const targetId = run.id;
    const result = await options.fetchers.cancelPromotionRun(targetId);
    if (disposed) return result;
    if (snapshot.activeRun?.id !== targetId) return result;
    if (result.ok) {
      snapshot = {
        ...snapshot,
        cancel: IDLE_MUTATION,
        activeRun: result.data,
        runStatus: { status: "loaded", data: result.data },
      };
      // cancelled is terminal — stop polling explicitly (also handled by
      // maybeReschedulePoll but this makes the intent obvious).
      stopPoll();
    } else {
      const { message, failureType } = classify(result);
      snapshot = { ...snapshot, cancel: { status: "error", message, failureType } };
    }
    return result;
  }

  function setActiveRun(run: MigrationPromotionRunResponse | null): void {
    if (disposed) return;
    if (snapshot.activeRun?.id === run?.id && run !== null) {
      // Same id — treat as an in-place update (mutations funnel through
      // their own action methods; this branch handles callers that pass a
      // freshly-fetched row alongside setActiveRun).
      snapshot = {
        ...snapshot,
        activeRun: run,
        runStatus: { status: "loaded", data: run },
      };
      maybeReschedulePoll();
      return;
    }
    // Different run (or clearing) — drop bundle and any in-flight loads
    // so the next render never mixes payloads from two runs.
    runController?.abort();
    runController = null;
    bundleController?.abort();
    bundleController = null;
    stopPoll();
    snapshot = {
      ...snapshot,
      activeRun: run,
      runStatus: run ? { status: "loaded", data: run } : IDLE,
      bundle: IDLE,
      driftCheck: IDLE_MUTATION,
      import: IDLE_MUTATION,
      apply: IDLE_MUTATION,
      cancel: IDLE_MUTATION,
    };
    if (run) maybeReschedulePoll();
  }

  function refreshActiveRun(): void {
    if (disposed) return;
    if (!snapshot.activeRun) return;
    void loadActiveRun();
  }

  function loadBundle(): void {
    if (disposed) return;
    void loadBundleImpl();
  }

  function clearBundle(): void {
    if (disposed) return;
    bundleController?.abort();
    bundleController = null;
    snapshot = { ...snapshot, bundle: IDLE };
  }

  function refreshEnvironments(): void {
    if (disposed) return;
    void loadEnvironments(false);
  }

  function replaceEnvironment(row: MigrationEnvironmentResponse): void {
    if (disposed) return;
    if (snapshot.environments.status !== "loaded") {
      // Nothing loaded yet — refresh from the server rather than seeding
      // an incomplete list from a single mutation result.
      void loadEnvironments(false);
      return;
    }
    const existing = snapshot.environments.data;
    const idx = existing.findIndex((e) => e.id === row.id);
    const nextItems =
      idx === -1
        ? [...existing, row]
        : [...existing.slice(0, idx), row, ...existing.slice(idx + 1)];
    // Re-sort to match backend ordering (promotion_order asc, then name).
    nextItems.sort((a, b) => {
      if (a.promotion_order !== b.promotion_order) return a.promotion_order - b.promotion_order;
      return a.name.localeCompare(b.name);
    });
    snapshot = { ...snapshot, environments: { status: "loaded", data: nextItems } };
  }

  function removeEnvironment(environmentId: string): void {
    if (disposed) return;
    if (snapshot.environments.status !== "loaded") return;
    snapshot = {
      ...snapshot,
      environments: {
        status: "loaded",
        data: snapshot.environments.data.filter((e) => e.id !== environmentId),
      },
    };
  }

  function currentStep(): PromotionWizardStep {
    const phase = phaseOf(snapshot.activeRun);
    if (!phase) return "create";
    if (FINAL_PHASES.has(phase)) return "terminal";
    switch (phase) {
      case "created":
      case "drift_checking":
      case "blocked":
        return "drift_check";
      case "ready":
        return "import";
      case "importing":
      case "imported":
      case "applying":
        return "apply";
      default:
        return "terminal";
    }
  }

  function handleRefreshEvent(_event: MigrationRefreshEvent): void {
    if (disposed) return;
    // Promotion has no dedicated realtime event today (§ 4.7.1). Any peer-
    // scoped activity that reaches us is a hint that either an environment
    // or a run may have moved; refresh both, but only re-issue the run
    // fetch when we actually have one loaded.
    void loadEnvironments(false);
    if (snapshot.activeRun) void loadActiveRun();
  }

  function dispose(): void {
    if (disposed) return;
    disposed = true;
    generation++;
    envController?.abort();
    envController = null;
    runController?.abort();
    runController = null;
    bundleController?.abort();
    bundleController = null;
    stopPoll();
    for (const unsubscribe of unsubscribers) unsubscribe();
    unsubscribers.length = 0;
  }

  void loadEnvironments(true);

  return {
    get snapshot() {
      return snapshot;
    },
    refreshEnvironments,
    replaceEnvironment,
    removeEnvironment,
    setActiveRun,
    refreshActiveRun,
    loadBundle,
    clearBundle,
    createRun,
    driftCheck,
    importRun,
    applyRun,
    cancelRun,
    currentStep,
    dispose,
  };
}
