import type {
  ApiFailure,
  BackupsBackupRecord,
  BackupsGetBackupResponse,
  BackupsHealthResponse,
  BackupsListBackupsParams,
  BackupsRestoreJobStatusResponse,
} from "$lib/api/types";
import type { BackupsApi } from "$lib/api/engine/backups";

/**
 * Backup-domain shared state (task 3).
 *
 * One store per mounted surface (factory, not a singleton) wrapping list
 * polling, restore-job polling, and drill-watch polling around BackupsApi.
 * Follows `stores/migrations/apply-status-poller.svelte.ts`: injected
 * scheduler + visibility shims, aborted requests silent by design,
 * connection-scope guard (dispose + recreate on connection change, late
 * responses dropped), and `dispose()` as terminal cleanup.
 *
 * Reactive-loop guard (solution archive: svelte5-effect-self-reference-loop):
 * components must treat `snapshot` as read-only output. Never feed a snapshot
 * field back into a setter from inside `$effect` — only user events and the
 * store's own poll continuations write state.
 */

export interface BackupsStoreFetchers {
  api: Pick<
    BackupsApi,
    | "listBackups"
    | "getBackup"
    | "getRestoreJobStatus"
    | "getBackupHealth"
    | "classifyFailure"
  >;
  getAccessToken: () => string | null | undefined;
}

export interface VisibilitySource {
  isHidden(): boolean;
  onChange(listener: () => void): () => void;
}

export interface PollerScheduler {
  setTimeout(fn: () => void, ms: number): unknown;
  clearTimeout(handle: unknown): void;
}

export interface BackupsStoreOptions extends BackupsStoreFetchers {
  connectionId: string;
  activeIntervalMs?: number;
  hiddenIntervalMs?: number;
  scheduler?: PollerScheduler;
  visibility?: VisibilitySource;
}

export type BackupsListError = { kind: "failure"; failure: ApiFailure } | { kind: "network" };

export interface BackupsListSnapshot {
  backups: BackupsBackupRecord[];
  total: number;
  loading: boolean;
  error: BackupsListError | null;
  /** True while any record is pending/running (list poller active). */
  hasActiveJob: boolean;
}

export interface BackupsDetailSnapshot {
  backup: BackupsGetBackupResponse | null;
  loading: boolean;
  error: BackupsListError | null;
}

export type BackupsJobOutcome =
  | { kind: "completed"; job: BackupsRestoreJobStatusResponse }
  | { kind: "failed"; job: BackupsRestoreJobStatusResponse }
  | { kind: "expired" }
  | { kind: "network" };

export interface BackupsStore {
  readonly snapshot: BackupsListSnapshot;
  readonly detailSnapshot: BackupsDetailSnapshot;
  readonly disposed: boolean;
  /** One-shot list load. Aborts any in-flight list request first. */
  load(params?: BackupsListBackupsParams): Promise<void>;
  /**
   * One-shot detail fetch (`GET /{connection_id}/{backup_id}`). Aborts any
   * in-flight detail request first. Returns the typed record for callers that
   * want to react without reading detailSnapshot again.
   */
  loadDetail(backupId: string): Promise<BackupsGetBackupResponse | null>;
  /** Clears the detail slice (used when the drawer/route unmounts). */
  clearDetail(): void;
  /** Start list polling; polls only while a job is active, stops when quiet. */
  startListPolling(params?: BackupsListBackupsParams): void;
  stopListPolling(): void;
  /**
   * Track a restore/preflight/start job to COMPLETED/FAILED, then stop.
   * 404 resolves as expired (1-hour Redis TTL lapsed). Aborted polls are silent.
   */
  trackJob(jobId: string, onDone: (outcome: BackupsJobOutcome) => void): void;
  stopJobTracking(): void;
  /**
   * Watch health until a new full_drill row lands or attempts run out.
   * Resolves true on arrival, false on timeout/expiry. Used after 202 drill.
   */
  watchDrill(backupId: string, knownCheckCount: number, maxAttempts?: number): Promise<boolean>;
  /** Persist the active restore-session id (no GET-by-id exists to recover it). */
  setRestoreSessionId(id: string | null): void;
  readonly restoreSessionId: string | null;
  /** Terminal cleanup: stops pollers, aborts in-flight, drops late responses. */
  dispose(): void;
}

const defaultScheduler: PollerScheduler = {
  setTimeout: (fn, ms) => globalThis.setTimeout(fn, ms),
  clearTimeout: (handle) => globalThis.clearTimeout(handle as ReturnType<typeof setTimeout>),
};

const domVisibilitySource: VisibilitySource = {
  isHidden: () => (typeof document !== "undefined" ? document.hidden : false),
  onChange(listener) {
    if (typeof document === "undefined") return () => {};
    const handler = () => listener();
    document.addEventListener("visibilitychange", handler);
    return () => document.removeEventListener("visibilitychange", handler);
  },
};

export function createBackupsStore(options: BackupsStoreOptions): BackupsStore {
  const {
    api,
    getAccessToken,
    connectionId,
    activeIntervalMs = 5000,
    hiddenIntervalMs = 30000,
    scheduler = defaultScheduler,
    visibility = domVisibilitySource,
  } = options;

  let backups = $state<BackupsBackupRecord[]>([]);
  let total = $state(0);
  let loading = $state(false);
  let error = $state<BackupsListError | null>(null);
  let detailBackup = $state<BackupsGetBackupResponse | null>(null);
  let detailLoading = $state(false);
  let detailError = $state<BackupsListError | null>(null);
  let restoreSessionId = $state<string | null>(null);
  let disposed = $state(false);

  let generation = 0;
  let listTimer: unknown = null;
  let listController: AbortController | null = null;
  let listParams: BackupsListBackupsParams = {};
  let listPolling = false;
  let detailController: AbortController | null = null;
  let detailGeneration = 0;
  let jobTimer: unknown = null;
  let jobController: AbortController | null = null;
  let jobPolling = false;

  const hasActiveJob = (rows: BackupsBackupRecord[]): boolean =>
    rows.some((b) => b.status === "pending" || b.status === "running");

  function clearTimer(handle: unknown): void {
    if (handle !== null) scheduler.clearTimeout(handle);
  }

  function snapshot(): BackupsListSnapshot {
    return {
      backups,
      total,
      loading,
      error,
      hasActiveJob: hasActiveJob(backups),
    };
  }

  function detailSnapshot(): BackupsDetailSnapshot {
    return {
      backup: detailBackup,
      loading: detailLoading,
      error: detailError,
    };
  }

  async function load(params: BackupsListBackupsParams = {}): Promise<void> {
    if (disposed) return;
    const gen = ++generation;
    listController?.abort();
    listController = new AbortController();
    listParams = params;
    loading = true;
    error = null;
    try {
      const res = await api.listBackups(
        connectionId,
        params,
        getAccessToken(),
        listController.signal
      );
      if (disposed || gen !== generation) return;
      if (res.ok) {
        backups = res.data.backups ?? [];
        total = res.data.total ?? 0;
      } else {
        error = { kind: "failure", failure: res };
      }
    } catch (err) {
      if (disposed || gen !== generation) return;
      if (err instanceof DOMException && err.name === "AbortError") return;
      error = { kind: "network" };
    } finally {
      if (!disposed && gen === generation) loading = false;
    }
  }

  async function loadDetail(backupId: string): Promise<BackupsGetBackupResponse | null> {
    if (disposed) return null;
    const gen = ++detailGeneration;
    detailController?.abort();
    detailController = new AbortController();
    detailLoading = true;
    detailError = null;
    try {
      const res = await api.getBackup(
        connectionId,
        backupId,
        getAccessToken(),
        detailController.signal
      );
      if (disposed || gen !== detailGeneration) return null;
      if (res.ok) {
        detailBackup = res.data;
        return res.data;
      }
      detailError = { kind: "failure", failure: res };
      detailBackup = null;
      return null;
    } catch (err) {
      if (disposed || gen !== detailGeneration) return null;
      if (err instanceof DOMException && err.name === "AbortError") return null;
      detailError = { kind: "network" };
      detailBackup = null;
      return null;
    } finally {
      if (!disposed && gen === detailGeneration) detailLoading = false;
    }
  }

  function clearDetail(): void {
    detailGeneration += 1;
    detailController?.abort();
    detailController = null;
    detailBackup = null;
    detailError = null;
    detailLoading = false;
  }

  function scheduleListPoll(): void {
    clearTimer(listTimer);
    listTimer = null;
    if (!listPolling || disposed) return;
    const interval = visibility.isHidden() ? hiddenIntervalMs : activeIntervalMs;
    listTimer = scheduler.setTimeout(async () => {
      listTimer = null;
      if (!listPolling || disposed) return;
      await load(listParams);
      if (!disposed && listPolling) {
        if (hasActiveJob(backups)) scheduleListPoll();
        else listPolling = false;
      }
    }, interval);
  }

  function startListPolling(params: BackupsListBackupsParams = {}): void {
    if (disposed || listPolling) return;
    listPolling = true;
    void load(params).then(() => {
      if (disposed || !listPolling) return;
      if (hasActiveJob(backups)) scheduleListPoll();
      else listPolling = false;
    });
  }

  function stopListPolling(): void {
    listPolling = false;
    clearTimer(listTimer);
    listTimer = null;
    listController?.abort();
    listController = null;
  }

  function trackJob(jobId: string, onDone: (outcome: BackupsJobOutcome) => void): void {
    if (disposed) return;
    stopJobTracking();
    jobPolling = true;
    const gen = ++generation;
    const tick = async (): Promise<void> => {
      jobTimer = null;
      if (!jobPolling || disposed || gen !== generation) return;
      jobController?.abort();
      jobController = new AbortController();
      try {
        const res = await api.getRestoreJobStatus(jobId, getAccessToken(), jobController.signal);
        if (!jobPolling || disposed || gen !== generation) return;
        if (!res.ok) {
          jobPolling = false;
          onDone(res.meta.status === 404 ? { kind: "expired" } : { kind: "network" });
          return;
        }
        if (res.data.status === "COMPLETED") {
          jobPolling = false;
          onDone({ kind: "completed", job: res.data });
          return;
        }
        if (res.data.status === "FAILED") {
          jobPolling = false;
          onDone({ kind: "failed", job: res.data });
          return;
        }
      } catch (err) {
        if (!jobPolling || disposed || gen !== generation) return;
        if (err instanceof DOMException && err.name === "AbortError") return;
        jobPolling = false;
        onDone({ kind: "network" });
        return;
      }
      const interval = visibility.isHidden() ? hiddenIntervalMs : activeIntervalMs;
      jobTimer = scheduler.setTimeout(() => void tick(), interval);
    };
    void tick();
  }

  function stopJobTracking(): void {
    jobPolling = false;
    clearTimer(jobTimer);
    jobTimer = null;
    jobController?.abort();
    jobController = null;
  }

  async function watchDrill(
    backupId: string,
    knownCheckCount: number,
    maxAttempts = 60
  ): Promise<boolean> {
    const token = getAccessToken();
    for (let attempt = 0; attempt < maxAttempts; attempt += 1) {
      if (disposed) return false;
      try {
        const res = await api.getBackupHealth(connectionId, backupId, token);
        if (disposed) return false;
        if (res.ok) {
          const checks: BackupsHealthResponse["checks"] = res.data.checks ?? [];
          if (checks.length > knownCheckCount && checks.some((c) => c.kind === "full_drill")) {
            return true;
          }
        }
      } catch {
        // Transient poll failure — keep watching until attempts run out.
      }
      await new Promise<void>((resolve) => {
        scheduler.setTimeout(() => resolve(), activeIntervalMs * 2);
      });
    }
    return false;
  }

  function setRestoreSessionId(id: string | null): void {
    restoreSessionId = id;
  }

  function dispose(): void {
    disposed = true;
    generation += 1;
    stopListPolling();
    stopJobTracking();
    detailGeneration += 1;
    detailController?.abort();
    detailController = null;
  }

  const unsubscribeVisibility = visibility.onChange(() => {
    if (!visibility.isHidden() && listPolling) scheduleListPoll();
  });

  return {
    get snapshot() {
      return snapshot();
    },
    get detailSnapshot() {
      return detailSnapshot();
    },
    get disposed() {
      return disposed;
    },
    load,
    loadDetail,
    clearDetail,
    startListPolling,
    stopListPolling,
    trackJob,
    stopJobTracking,
    watchDrill,
    setRestoreSessionId,
    get restoreSessionId() {
      return restoreSessionId;
    },
    dispose() {
      unsubscribeVisibility();
      dispose();
    },
  };
}
