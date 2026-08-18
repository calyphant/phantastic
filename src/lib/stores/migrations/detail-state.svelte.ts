import type {
  ApiResult,
  ExportMigrationResponse,
  MigrationApprovalStatusResponse,
  MigrationConflictDiffResponse,
  MigrationExplainConflictsResponse,
  MigrationResponse,
  MigrationSuggestRenameResolutionResponse,
} from "$lib/api/types";
import type { MigrationsApi } from "$lib/api/engine/migrations";

/**
 * Tab set fixed by surface map § 4.2.1. The panel does not accept a
 * caller-defined tab list — a new tab requires an update to the surface map
 * and the drift-guard tests co-located with this file.
 */
export type DetailPanelTab = "overview" | "sql" | "conflicts" | "approvals" | "events";

export const DETAIL_PANEL_TABS: readonly DetailPanelTab[] = [
  "overview",
  "sql",
  "conflicts",
  "approvals",
  "events",
];

export type LoadStatus<T> =
  | { status: "idle" }
  | { status: "loading" }
  | { status: "loaded"; data: T }
  | { status: "not_found" }
  | { status: "error"; message: string; failureType: string | null };

export interface DetailFetchers {
  get: (
    connectionId: string,
    migrationId: string,
    signal: AbortSignal
  ) => Promise<ApiResult<MigrationResponse>>;
  approvalStatus: (
    connectionId: string,
    migrationId: string,
    signal: AbortSignal
  ) => Promise<ApiResult<MigrationApprovalStatusResponse>>;
  conflictDiff: (
    connectionId: string,
    migrationId: string,
    schemaName: string | null,
    signal: AbortSignal
  ) => Promise<ApiResult<MigrationConflictDiffResponse>>;
  explainConflicts: (
    connectionId: string,
    migrationId: string,
    signal: AbortSignal
  ) => Promise<ApiResult<MigrationExplainConflictsResponse>>;
  suggestRenameResolution: (
    connectionId: string,
    migrationId: string,
    signal: AbortSignal
  ) => Promise<ApiResult<MigrationSuggestRenameResolutionResponse>>;
  export: (
    connectionId: string,
    migrationId: string,
    signal: AbortSignal
  ) => Promise<ApiResult<ExportMigrationResponse>>;
  /**
   * Optional events fetcher. Surface map § 4.2.1 lists `get` / `export` /
   * `approvalStatus` / `conflictDiff` explicitly and folds events into the
   * "events tab" without naming the endpoint — kept optional here so callers
   * that reuse the audit-page listEvents can inject it, and the panel gracefully
   * shows an idle events tab if they don't.
   */
  listEvents?: (
    connectionId: string,
    migrationId: string,
    signal: AbortSignal
  ) => Promise<ApiResult<{ items: unknown[] }>>;
  /**
   * Classifier for API failures. Wired to `MigrationsApi.classifyFailure` in
   * production; tests stub it to steer branches deterministically without
   * building the whole failure envelope.
   */
  classifyFailure: (failure: Extract<ApiResult<unknown>, { ok: false }>) => string;
}

/**
 * Adapts a `MigrationsApi` instance to the injected-fetcher shape the state
 * module consumes. Kept as a thin wrapper so tests can bypass it entirely.
 */
export function createDetailFetchersFromApi(api: MigrationsApi): DetailFetchers {
  return {
    get: (connectionId, migrationId) => api.get(connectionId, migrationId),
    approvalStatus: (connectionId, migrationId) => api.approvalStatus(connectionId, migrationId),
    conflictDiff: (connectionId, migrationId, schemaName) =>
      api.conflictDiff(
        connectionId,
        migrationId,
        schemaName ? { schema_name: schemaName } : {}
      ),
    explainConflicts: (connectionId, migrationId) => api.explainConflicts(connectionId, migrationId),
    suggestRenameResolution: (connectionId, migrationId) =>
      api.suggestRenameResolution(connectionId, migrationId),
    export: (connectionId, migrationId) => api.export(connectionId, migrationId),
    classifyFailure: (failure) => api.classifyFailure(failure),
  };
}

export interface MigrationDetailStateOptions {
  connectionId: string;
  fetchers: DetailFetchers;
  /** Initial tab; defaults to overview per § 4.2.1. */
  initialTab?: DetailPanelTab;
  onError?: (error: unknown) => void;
}

export interface MigrationDetailSnapshot {
  migrationId: string | null;
  tab: DetailPanelTab;
  migration: LoadStatus<MigrationResponse>;
  approval: LoadStatus<MigrationApprovalStatusResponse>;
  conflictDiff: LoadStatus<MigrationConflictDiffResponse>;
  /** Selected schema for `conflictDiff` (§ 4.7.5) — null means "all schemas". */
  conflictDiffSchemaName: string | null;
  aiExplanation: LoadStatus<MigrationExplainConflictsResponse>;
  renameSuggestions: LoadStatus<MigrationSuggestRenameResolutionResponse>;
  exportResult: LoadStatus<ExportMigrationResponse>;
  events: LoadStatus<{ items: unknown[] }>;
}

export interface MigrationDetailState {
  readonly snapshot: MigrationDetailSnapshot;
  /**
   * Point the panel at a new migration id. Aborts every in-flight sub-load for
   * the previous id, resets tab sub-state, and re-fires the eager loads
   * (`get`, `approvalStatus`). Passing null closes the panel and clears state.
   */
  selectMigration(migrationId: string | null): void;
  setTab(tab: DetailPanelTab): void;
  setConflictDiffSchema(schemaName: string | null): void;
  /** Manual retry / refresh handles for the individual sub-loads. */
  reloadMigration(): void;
  reloadApproval(): void;
  reloadConflictDiff(): void;
  requestAiExplanation(): void;
  requestRenameSuggestions(): void;
  requestExport(): void;
  reloadEvents(): void;
  dispose(): void;
}

const IDLE: LoadStatus<never> = { status: "idle" };

function emptySnapshot(initialTab: DetailPanelTab): MigrationDetailSnapshot {
  return {
    migrationId: null,
    tab: initialTab,
    migration: IDLE,
    approval: IDLE,
    conflictDiff: IDLE,
    conflictDiffSchemaName: null,
    aiExplanation: IDLE,
    renameSuggestions: IDLE,
    exportResult: IDLE,
    events: IDLE,
  };
}

/**
 * Detail-panel state for surface map § 4.2.1 and § 6.
 *
 * Responsibilities:
 * - Eager: `get` + `approvalStatus` on selection. Both re-run on selectMigration.
 * - Lazy: `conflictDiff` loads when the conflicts tab is entered or the schema
 *   selector changes. AI explanation and rename suggestions load only on
 *   explicit request from the conflicts tab.
 * - Export is on-demand from the overview action; a failure surfaces on the
 *   exportResult slot without clobbering `migration`.
 * - Events are on-demand from the events tab when a listEvents fetcher is wired.
 *
 * Abort discipline: every sub-load owns an AbortController scoped to a
 * per-slot generation counter, plus a panel-wide generation that bumps on
 * `selectMigration` and `dispose`. Late responses check both counters before
 * writing to the snapshot — a stale id or a stale attempt within the same id
 * both drop themselves silently.
 *
 * Failure isolation:
 * - Migration `get` maps 404 (`migration_not_found`) to `not_found`; every
 *   other failure lands on `error` with the classifier's failureType.
 * - Conflict diff writes `loaded` even when `projection_complete: false` so the
 *   partial projection stays visible; the panel decides how to badge the warning.
 * - AI explanation errors write `error` on `aiExplanation` only; they never
 *   touch `conflictDiff` (§ 4.2.1 acceptance: AI failures do not block the
 *   deterministic diff).
 */
export function createMigrationDetailState(
  options: MigrationDetailStateOptions
): MigrationDetailState {
  const initialTab = options.initialTab ?? "overview";
  let snapshot = $state<MigrationDetailSnapshot>(emptySnapshot(initialTab));
  let disposed = false;

  // Panel-wide id generation. Every sub-load captures the id-gen at start; a
  // response wins only if id-gen matches when it returns.
  let idGeneration = 0;

  // Per-slot generation. Bumped by manual reload/request helpers so a retry
  // supersedes an already in-flight attempt on the same id.
  const slotGeneration: Record<SubLoadKey, number> = {
    migration: 0,
    approval: 0,
    conflictDiff: 0,
    aiExplanation: 0,
    renameSuggestions: 0,
    exportResult: 0,
    events: 0,
  };

  const slotController: Record<SubLoadKey, AbortController | null> = {
    migration: null,
    approval: null,
    conflictDiff: null,
    aiExplanation: null,
    renameSuggestions: null,
    exportResult: null,
    events: null,
  };

  function abortSlot(key: SubLoadKey): void {
    const controller = slotController[key];
    if (controller) {
      controller.abort();
      slotController[key] = null;
    }
  }

  function abortAll(): void {
    for (const key of Object.keys(slotController) as SubLoadKey[]) abortSlot(key);
  }

  function setSlot<K extends SubLoadKey>(key: K, next: MigrationDetailSnapshot[K]): void {
    snapshot = { ...snapshot, [key]: next };
  }

  async function runSubLoad<T, K extends SubLoadKey>(
    key: K,
    migrationId: string,
    idAtStart: number,
    run: (signal: AbortSignal) => Promise<ApiResult<T>>,
    onSuccess: (data: T) => MigrationDetailSnapshot[K],
    onFailure?: (failureType: string, message: string) => MigrationDetailSnapshot[K] | null
  ): Promise<void> {
    slotGeneration[key]++;
    const slotGenAtStart = slotGeneration[key];
    abortSlot(key);
    const controller = new AbortController();
    slotController[key] = controller;
    setSlot(key, { status: "loading" } as MigrationDetailSnapshot[K]);

    try {
      const result = await run(controller.signal);
      if (disposed) return;
      if (idAtStart !== idGeneration) return;
      if (slotGenAtStart !== slotGeneration[key]) return;
      if (snapshot.migrationId !== migrationId) return;

      if (result.ok) {
        setSlot(key, onSuccess(result.data));
      } else {
        const failureType = options.fetchers.classifyFailure(result);
        const message =
          typeof result.error.detail === "string"
            ? result.error.detail
            : (result.error.detail as { message?: string } | null)?.message ?? result.error.error;
        const custom = onFailure?.(failureType, message);
        setSlot(
          key,
          (custom ??
            ({
              status: "error",
              message,
              failureType,
            } satisfies LoadStatus<never>)) as MigrationDetailSnapshot[K]
        );
      }
    } catch (err) {
      if (controller.signal.aborted) return;
      if (disposed) return;
      if (idAtStart !== idGeneration) return;
      if (slotGenAtStart !== slotGeneration[key]) return;
      const message = err instanceof Error ? err.message : "Network error";
      setSlot(key, {
        status: "error",
        message,
        failureType: null,
      } as MigrationDetailSnapshot[K]);
      options.onError?.(err);
    } finally {
      if (slotController[key] === controller) slotController[key] = null;
    }
  }

  function loadMigration(): void {
    const migrationId = snapshot.migrationId;
    if (!migrationId) return;
    const idAtStart = idGeneration;
    void runSubLoad(
      "migration",
      migrationId,
      idAtStart,
      (signal) => options.fetchers.get(options.connectionId, migrationId, signal),
      (data) => ({ status: "loaded", data }),
      (failureType, message) => {
        if (failureType === "migration_not_found" || failureType === "not_found") {
          return { status: "not_found" };
        }
        return { status: "error", message, failureType };
      }
    );
  }

  function loadApproval(): void {
    const migrationId = snapshot.migrationId;
    if (!migrationId) return;
    const idAtStart = idGeneration;
    void runSubLoad(
      "approval",
      migrationId,
      idAtStart,
      (signal) => options.fetchers.approvalStatus(options.connectionId, migrationId, signal),
      (data) => ({ status: "loaded", data })
    );
  }

  function loadConflictDiff(): void {
    const migrationId = snapshot.migrationId;
    if (!migrationId) return;
    const idAtStart = idGeneration;
    const schemaName = snapshot.conflictDiffSchemaName;
    void runSubLoad(
      "conflictDiff",
      migrationId,
      idAtStart,
      (signal) =>
        options.fetchers.conflictDiff(options.connectionId, migrationId, schemaName, signal),
      (data) => ({ status: "loaded", data })
    );
  }

  function loadAiExplanation(): void {
    const migrationId = snapshot.migrationId;
    if (!migrationId) return;
    const idAtStart = idGeneration;
    void runSubLoad(
      "aiExplanation",
      migrationId,
      idAtStart,
      (signal) => options.fetchers.explainConflicts(options.connectionId, migrationId, signal),
      (data) => ({ status: "loaded", data })
    );
  }

  function loadRenameSuggestions(): void {
    const migrationId = snapshot.migrationId;
    if (!migrationId) return;
    const idAtStart = idGeneration;
    void runSubLoad(
      "renameSuggestions",
      migrationId,
      idAtStart,
      (signal) =>
        options.fetchers.suggestRenameResolution(options.connectionId, migrationId, signal),
      (data) => ({ status: "loaded", data })
    );
  }

  function loadExport(): void {
    const migrationId = snapshot.migrationId;
    if (!migrationId) return;
    const idAtStart = idGeneration;
    void runSubLoad(
      "exportResult",
      migrationId,
      idAtStart,
      (signal) => options.fetchers.export(options.connectionId, migrationId, signal),
      (data) => ({ status: "loaded", data })
    );
  }

  function loadEvents(): void {
    const migrationId = snapshot.migrationId;
    if (!migrationId) return;
    const fetcher = options.fetchers.listEvents;
    if (!fetcher) return;
    const idAtStart = idGeneration;
    void runSubLoad(
      "events",
      migrationId,
      idAtStart,
      (signal) => fetcher(options.connectionId, migrationId, signal),
      (data) => ({ status: "loaded", data })
    );
  }

  function selectMigration(migrationId: string | null): void {
    if (disposed) return;
    idGeneration++;
    abortAll();
    snapshot = { ...emptySnapshot(snapshot.tab), migrationId };
    if (migrationId) {
      loadMigration();
      loadApproval();
      if (snapshot.tab === "conflicts") loadConflictDiff();
      if (snapshot.tab === "events") loadEvents();
    }
  }

  function setTab(tab: DetailPanelTab): void {
    if (disposed) return;
    if (snapshot.tab === tab) return;
    snapshot = { ...snapshot, tab };
    if (!snapshot.migrationId) return;
    if (tab === "conflicts" && snapshot.conflictDiff.status === "idle") loadConflictDiff();
    if (tab === "events" && snapshot.events.status === "idle") loadEvents();
  }

  function setConflictDiffSchema(schemaName: string | null): void {
    if (disposed) return;
    if (snapshot.conflictDiffSchemaName === schemaName) return;
    snapshot = { ...snapshot, conflictDiffSchemaName: schemaName };
    if (snapshot.migrationId) loadConflictDiff();
  }

  function dispose(): void {
    if (disposed) return;
    disposed = true;
    idGeneration++;
    abortAll();
  }

  return {
    get snapshot() {
      return snapshot;
    },
    selectMigration,
    setTab,
    setConflictDiffSchema,
    reloadMigration: loadMigration,
    reloadApproval: loadApproval,
    reloadConflictDiff: loadConflictDiff,
    requestAiExplanation: loadAiExplanation,
    requestRenameSuggestions: loadRenameSuggestions,
    requestExport: loadExport,
    reloadEvents: loadEvents,
    dispose,
  };
}

type SubLoadKey =
  | "migration"
  | "approval"
  | "conflictDiff"
  | "aiExplanation"
  | "renameSuggestions"
  | "exportResult"
  | "events";
