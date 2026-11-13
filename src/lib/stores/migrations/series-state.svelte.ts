import type {
  ApiResult,
  ListMigrationSeriesParams,
  MigrationSeriesCompareResponse,
  MigrationSeriesResponse,
  MigrationSeriesTreeResponse,
} from "#lib/api/types.ts";
import type { MigrationsApi } from "#lib/api/engine/migrations.ts";
import type {
  MigrationEventRefreshDispatcher,
  MigrationRefreshEvent,
  MigrationRefreshTarget,
} from "./event-refresh-dispatcher.svelte";

export type LoadStatus<T> =
  | { status: "idle" }
  | { status: "loading" }
  | { status: "loaded"; data: T }
  | { status: "error"; message: string; failureType: string | null };

/**
 * A compare-cache entry is keyed by the (source, target) pair so switching
 * back to a previously-compared target on the same source is instantaneous;
 * only new pairs re-hit the network.
 */
export interface SeriesCompareCacheEntry {
  sourceSeriesId: string;
  targetSeriesId: string;
  status: LoadStatus<MigrationSeriesCompareResponse>;
}

/**
 * Rebase and merge return `series_operation_lock_contention` when another
 * operation holds the lock; the page surfaces the banner in § 4.1.4 from this
 * flag. The dispatcher's series-scoped events (activated/archived/restored)
 * clear the lock because they mark the concluding transition.
 */
export interface SeriesOperationLockState {
  locked: boolean;
  seriesId: string | null;
  observedAt: number | null;
  message: string | null;
}

export interface SeriesFetchers {
  list: (
    connectionId: string,
    params: ListMigrationSeriesParams,
    signal: AbortSignal
  ) => Promise<ApiResult<{ items: MigrationSeriesResponse[] } | MigrationSeriesResponse[]>>;
  tree: (
    connectionId: string,
    params: ListMigrationSeriesParams,
    signal: AbortSignal
  ) => Promise<ApiResult<MigrationSeriesTreeResponse>>;
  get: (
    connectionId: string,
    seriesId: string,
    signal: AbortSignal
  ) => Promise<ApiResult<MigrationSeriesResponse>>;
  compare: (
    connectionId: string,
    sourceSeriesId: string,
    targetSeriesId: string,
    signal: AbortSignal
  ) => Promise<ApiResult<MigrationSeriesCompareResponse>>;
  classifyFailure: (failure: Extract<ApiResult<unknown>, { ok: false }>) => string;
}

/**
 * Wire a `MigrationsApi` instance into the fetcher shape the state module
 * consumes. The API's paginated list returns `{ items, total, ... }`; the
 * state module accepts either that envelope or a raw array so tests can
 * bypass pagination without reproducing every field.
 */
export function createSeriesFetchersFromApi(api: MigrationsApi): SeriesFetchers {
  return {
    list: (connectionId, params) => api.listSeries(connectionId, params),
    tree: (connectionId, params) => api.getSeriesTree(connectionId, params),
    get: (connectionId, seriesId) => api.getSeries(connectionId, seriesId),
    compare: (connectionId, sourceSeriesId, targetSeriesId) =>
      api.compareSeries(connectionId, sourceSeriesId, targetSeriesId),
    classifyFailure: (failure) => api.classifyFailure(failure),
  };
}

export interface SeriesStateOptions {
  connectionId: string;
  fetchers: SeriesFetchers;
  /**
   * Optional event dispatcher. When provided, the state registers for
   * `series` (targeted refresh on activated/archived/restored) and
   * `series_active_filter` (fired for the same events, kept as a separate
   * subscription so the timeline filter can react without going through
   * series-state) plus the connection-scoped `timeline` fall-through.
   */
  eventDispatcher?: MigrationEventRefreshDispatcher;
  initialParams?: ListMigrationSeriesParams;
  onError?: (error: unknown) => void;
}

export interface SeriesSnapshot {
  connectionId: string;
  params: ListMigrationSeriesParams;
  list: LoadStatus<MigrationSeriesResponse[]>;
  tree: LoadStatus<MigrationSeriesTreeResponse>;
  /** Currently-focused series id in the page (details pane / compare source). */
  selectedSeriesId: string | null;
  /** Detail load for the selected series; separate from list so refreshes don't clobber it. */
  selected: LoadStatus<MigrationSeriesResponse>;
  /** Target the compare panel is pointing at. Null when the panel isn't open. */
  compareTargetId: string | null;
  /**
   * Compare cache is keyed by `${sourceSeriesId}::${targetSeriesId}` — the
   * order matters because compare is directional (source→target diffs).
   */
  compareCache: Map<string, SeriesCompareCacheEntry>;
  operationLock: SeriesOperationLockState;
  loading: boolean;
  refreshing: boolean;
}

export interface SeriesState {
  readonly snapshot: SeriesSnapshot;
  refresh(): void;
  setParams(next: Partial<ListMigrationSeriesParams>): void;
  selectSeries(seriesId: string | null): void;
  /**
   * Point the compare panel at a target. Passing null clears the panel;
   * calling again with the same id is a no-op unless `force` is true.
   */
  setCompareTarget(targetSeriesId: string | null, options?: { force?: boolean }): void;
  /** Local mutation: splice an updated series row after a create/edit/activate/archive/restore. */
  replaceSeries(row: MigrationSeriesResponse): void;
  removeSeries(seriesId: string): void;
  /** Record a `series_operation_lock_contention` failure so the banner shows in § 4.1.4. */
  markOperationLock(seriesId: string, message?: string | null): void;
  clearOperationLock(): void;
  /** Look up the cached compare for the current source; null if not requested yet. */
  currentCompare(): SeriesCompareCacheEntry | null;
  dispose(): void;
}

const IDLE: LoadStatus<never> = { status: "idle" };

function toItems(
  raw: { items: MigrationSeriesResponse[] } | MigrationSeriesResponse[]
): MigrationSeriesResponse[] {
  return Array.isArray(raw) ? raw : raw.items;
}

/**
 * Row limit the canvas asks for on `GET /series/tree`.
 *
 * `migrations-frontend-guide.md` §6.2: "For a canvas that needs every
 * branch at once, pass `limit=500`". The tree endpoint's cap is 500 per
 * `migrations.md` §GET /{connection_id}/series/tree, so this constant is
 * both the ask and the ceiling. The list endpoint's paginated call
 * deliberately does not carry this — the compare-target dropdown and the
 * switcher never need every branch.
 */
export const CANVAS_TREE_LIMIT = 500;

function extractMessage(failure: Extract<ApiResult<unknown>, { ok: false }>): string {
  const detail = failure.error.detail;
  if (typeof detail === "string") return detail;
  if (detail && typeof detail === "object" && !Array.isArray(detail) && "message" in detail) {
    const m = (detail as { message?: unknown }).message;
    if (typeof m === "string") return m;
  }
  return failure.error.error;
}

function compareKey(sourceSeriesId: string, targetSeriesId: string): string {
  return `${sourceSeriesId}::${targetSeriesId}`;
}

/**
 * Series list + tree + selected + compare cache + operation lock state
 * for surface map § 4.1.4 and § 6.
 *
 * Responsibilities:
 * - Load `listSeries` + `getSeriesTree` in parallel on mount; distinguish
 *   the initial skeleton state (`loading`) from background refreshes
 *   (`refreshing`). The selected series's `getSeries` load is separate so
 *   a list refresh does not blank out the detail pane.
 * - Cache compare results per `(source, target)` pair; switching targets
 *   never re-hits the network for a pair already fetched, and setting the
 *   selected series clears the cache because the source changed.
 * - Track operation-lock state driven by `series_operation_lock_contention`
 *   failures returned from rebase/merge submits (rebase/merge modals call
 *   `markOperationLock` on that classifier). Any `series_activated`,
 *   `series_archived`, or `series_restored` event clears it — those are the
 *   backend's concluding transitions.
 * - Register with the event-refresh-dispatcher (§ 4.7.1) so both the series
 *   list and the compare cache re-hydrate when a peer session mutates the
 *   graph; a targeted event forces a re-fetch of the selected detail too.
 * - Abort discipline via a generation counter: late responses on a stale
 *   generation drop silently, so switching connections or selections mid-
 *   flight cannot resurrect old data.
 */
export function createMigrationSeriesState(options: SeriesStateOptions): SeriesState {
  const initialParams: ListMigrationSeriesParams = { ...(options.initialParams ?? {}) };
  let snapshot = $state<SeriesSnapshot>({
    connectionId: options.connectionId,
    params: initialParams,
    list: IDLE,
    tree: IDLE,
    selectedSeriesId: null,
    selected: IDLE,
    compareTargetId: null,
    // Plain Map here (and in the replacement builders below): the snapshot
    // is reactive as a whole (`{ ...snapshot, compareCache: next }`), so the
    // Map is treated as immutable data — SvelteMap's per-key tracking would
    // add overhead the immutable-snapshot pattern doesn't need.
    // eslint-disable-next-line svelte/prefer-svelte-reactivity
    compareCache: new Map(),
    operationLock: { locked: false, seriesId: null, observedAt: null, message: null },
    loading: false,
    refreshing: false,
  });

  let generation = 0;
  let listController: AbortController | null = null;
  let treeController: AbortController | null = null;
  let selectedController: AbortController | null = null;
  // Internal controller registry — not part of the reactive snapshot.
  // eslint-disable-next-line svelte/prefer-svelte-reactivity
  const compareControllers = new Map<string, AbortController>();
  let disposed = false;

  const unsubscribers: Array<() => void> = [];
  if (options.eventDispatcher) {
    const targets: MigrationRefreshTarget[] = ["series", "series_active_filter", "timeline"];
    for (const target of targets) {
      unsubscribers.push(
        options.eventDispatcher.register({
          target,
          connectionId: options.connectionId,
          handler: handleRefreshEvent,
        })
      );
    }
  }

  function abortAll(): void {
    listController?.abort();
    listController = null;
    treeController?.abort();
    treeController = null;
    selectedController?.abort();
    selectedController = null;
    for (const controller of compareControllers.values()) controller.abort();
    compareControllers.clear();
  }

  async function loadList(isInitial: boolean): Promise<void> {
    listController?.abort();
    const controller = new AbortController();
    listController = controller;
    const genAtStart = generation;
    try {
      const result = await options.fetchers.list(
        snapshot.connectionId,
        snapshot.params,
        controller.signal
      );
      if (disposed || genAtStart !== generation) return;
      if (result.ok) {
        snapshot = {
          ...snapshot,
          list: { status: "loaded", data: toItems(result.data) },
        };
      } else {
        const failureType = options.fetchers.classifyFailure(result);
        snapshot = {
          ...snapshot,
          list: { status: "error", message: extractMessage(result), failureType },
        };
      }
    } catch (err) {
      if (controller.signal.aborted) return;
      if (disposed || genAtStart !== generation) return;
      snapshot = {
        ...snapshot,
        list: {
          status: "error",
          message: err instanceof Error ? err.message : "Network error",
          failureType: null,
        },
      };
      options.onError?.(err);
    } finally {
      if (listController === controller) listController = null;
      if (isInitial && genAtStart === generation) {
        snapshot = { ...snapshot, loading: false };
      }
    }
  }

  async function loadTree(): Promise<void> {
    treeController?.abort();
    const controller = new AbortController();
    treeController = controller;
    const genAtStart = generation;
    try {
      // Canvas needs every branch in one call (§6.2 of the frontend guide).
      // Any `limit` on `snapshot.params` from the list side is overridden;
      // the store's list slot still uses the caller's paginated params.
      const result = await options.fetchers.tree(
        snapshot.connectionId,
        { ...snapshot.params, limit: CANVAS_TREE_LIMIT },
        controller.signal
      );
      if (disposed || genAtStart !== generation) return;
      if (result.ok) {
        snapshot = { ...snapshot, tree: { status: "loaded", data: result.data } };
      } else {
        const failureType = options.fetchers.classifyFailure(result);
        snapshot = {
          ...snapshot,
          tree: { status: "error", message: extractMessage(result), failureType },
        };
      }
    } catch (err) {
      if (controller.signal.aborted) return;
      if (disposed || genAtStart !== generation) return;
      snapshot = {
        ...snapshot,
        tree: {
          status: "error",
          message: err instanceof Error ? err.message : "Network error",
          failureType: null,
        },
      };
      options.onError?.(err);
    } finally {
      if (treeController === controller) treeController = null;
    }
  }

  async function loadSelected(seriesId: string): Promise<void> {
    selectedController?.abort();
    const controller = new AbortController();
    selectedController = controller;
    const genAtStart = generation;
    try {
      const result = await options.fetchers.get(snapshot.connectionId, seriesId, controller.signal);
      if (disposed || genAtStart !== generation) return;
      if (snapshot.selectedSeriesId !== seriesId) return;
      if (result.ok) {
        snapshot = { ...snapshot, selected: { status: "loaded", data: result.data } };
      } else {
        const failureType = options.fetchers.classifyFailure(result);
        snapshot = {
          ...snapshot,
          selected: { status: "error", message: extractMessage(result), failureType },
        };
      }
    } catch (err) {
      if (controller.signal.aborted) return;
      if (disposed || genAtStart !== generation) return;
      if (snapshot.selectedSeriesId !== seriesId) return;
      snapshot = {
        ...snapshot,
        selected: {
          status: "error",
          message: err instanceof Error ? err.message : "Network error",
          failureType: null,
        },
      };
      options.onError?.(err);
    } finally {
      if (selectedController === controller) selectedController = null;
    }
  }

  async function loadCompare(
    sourceSeriesId: string,
    targetSeriesId: string,
    force: boolean
  ): Promise<void> {
    const key = compareKey(sourceSeriesId, targetSeriesId);
    if (!force && snapshot.compareCache.get(key)?.status.status === "loaded") return;

    // Only one in-flight per key: cancel a duplicate so a rapid target flip
    // doesn't race two identical requests.
    compareControllers.get(key)?.abort();
    const controller = new AbortController();
    compareControllers.set(key, controller);
    const genAtStart = generation;

    setCompareEntry(key, {
      sourceSeriesId,
      targetSeriesId,
      status: { status: "loading" },
    });

    try {
      const result = await options.fetchers.compare(
        snapshot.connectionId,
        sourceSeriesId,
        targetSeriesId,
        controller.signal
      );
      if (disposed || genAtStart !== generation) return;
      if (result.ok) {
        setCompareEntry(key, {
          sourceSeriesId,
          targetSeriesId,
          status: { status: "loaded", data: result.data },
        });
      } else {
        const failureType = options.fetchers.classifyFailure(result);
        setCompareEntry(key, {
          sourceSeriesId,
          targetSeriesId,
          status: { status: "error", message: extractMessage(result), failureType },
        });
      }
    } catch (err) {
      if (controller.signal.aborted) return;
      if (disposed || genAtStart !== generation) return;
      setCompareEntry(key, {
        sourceSeriesId,
        targetSeriesId,
        status: {
          status: "error",
          message: err instanceof Error ? err.message : "Network error",
          failureType: null,
        },
      });
      options.onError?.(err);
    } finally {
      if (compareControllers.get(key) === controller) compareControllers.delete(key);
    }
  }

  function setCompareEntry(key: string, entry: SeriesCompareCacheEntry): void {
    // eslint-disable-next-line svelte/prefer-svelte-reactivity
    const next = new Map(snapshot.compareCache);
    next.set(key, entry);
    snapshot = { ...snapshot, compareCache: next };
  }

  function invalidateComparesForSource(sourceSeriesId: string | null): void {
    if (sourceSeriesId === null) {
      // eslint-disable-next-line svelte/prefer-svelte-reactivity
      snapshot = { ...snapshot, compareCache: new Map() };
      for (const controller of compareControllers.values()) controller.abort();
      compareControllers.clear();
      return;
    }
    // eslint-disable-next-line svelte/prefer-svelte-reactivity
    const next = new Map<string, SeriesCompareCacheEntry>();
    for (const [key, entry] of snapshot.compareCache) {
      if (entry.sourceSeriesId !== sourceSeriesId) next.set(key, entry);
    }
    for (const [key, controller] of compareControllers) {
      if (key.startsWith(`${sourceSeriesId}::`)) {
        controller.abort();
        compareControllers.delete(key);
      }
    }
    snapshot = { ...snapshot, compareCache: next };
  }

  function triggerLoad(isInitial: boolean): void {
    if (disposed) return;
    generation++;
    if (isInitial) {
      snapshot = {
        ...snapshot,
        loading: true,
        list: { status: "loading" },
        tree: { status: "loading" },
      };
    } else {
      snapshot = { ...snapshot, refreshing: true };
    }
    const promises: Array<Promise<unknown>> = [loadList(isInitial), loadTree()];
    if (snapshot.selectedSeriesId) promises.push(loadSelected(snapshot.selectedSeriesId));
    // Cached compares are recomputed on the next open; blowing them away on
    // every refresh would waste round trips. Rebase/merge success replaces
    // rows via replaceSeries, which explicitly invalidates.
    void Promise.allSettled(promises).then(() => {
      if (disposed) return;
      snapshot = { ...snapshot, refreshing: false };
    });
  }

  function handleRefreshEvent(event: MigrationRefreshEvent): void {
    // series_activated/archived/restored close the operation-lock window
    // regardless of which surface holds the lock — the concluding transition
    // is the signal to unlock.
    if (
      event.eventKind === "series_activated" ||
      event.eventKind === "series_archived" ||
      event.eventKind === "series_restored"
    ) {
      clearOperationLock();
    }
    triggerLoad(false);
  }

  function selectSeries(seriesId: string | null): void {
    if (disposed) return;
    if (snapshot.selectedSeriesId === seriesId) return;
    // Changing the source invalidates every compare cached against the old
    // source; a compare belongs to a source-target pair, not to the modal.
    invalidateComparesForSource(null);
    snapshot = {
      ...snapshot,
      selectedSeriesId: seriesId,
      selected: seriesId ? { status: "loading" } : IDLE,
      compareTargetId: null,
    };
    if (seriesId) void loadSelected(seriesId);
  }

  function setCompareTarget(targetSeriesId: string | null, opts: { force?: boolean } = {}): void {
    if (disposed) return;
    if (targetSeriesId === null) {
      snapshot = { ...snapshot, compareTargetId: null };
      return;
    }
    const sourceId = snapshot.selectedSeriesId;
    if (!sourceId) return;
    if (targetSeriesId === sourceId) return;
    const same = snapshot.compareTargetId === targetSeriesId;
    snapshot = { ...snapshot, compareTargetId: targetSeriesId };
    if (same && !opts.force) return;
    void loadCompare(sourceId, targetSeriesId, opts.force === true);
  }

  function replaceSeries(row: MigrationSeriesResponse): void {
    if (disposed) return;
    if (snapshot.list.status === "loaded") {
      const idx = snapshot.list.data.findIndex((s) => s.id === row.id);
      if (idx !== -1) {
        const next = [...snapshot.list.data];
        next[idx] = row;
        snapshot = { ...snapshot, list: { status: "loaded", data: next } };
      } else {
        snapshot = {
          ...snapshot,
          list: { status: "loaded", data: [...snapshot.list.data, row] },
        };
      }
    }
    if (snapshot.tree.status === "loaded") {
      const tree = snapshot.tree.data;
      const idx = tree.items.findIndex((s) => s.id === row.id);
      const nextItems =
        idx === -1
          ? [...tree.items, row]
          : [...tree.items.slice(0, idx), row, ...tree.items.slice(idx + 1)];
      snapshot = { ...snapshot, tree: { status: "loaded", data: { ...tree, items: nextItems } } };
    }
    if (snapshot.selectedSeriesId === row.id) {
      snapshot = { ...snapshot, selected: { status: "loaded", data: row } };
    }
    // The graph shape changed, so every cached compare against this series
    // (as source OR target) is now stale — the row moved, its head shifted,
    // or its status flipped in a way that changes the compare projection.
    // eslint-disable-next-line svelte/prefer-svelte-reactivity
    const next = new Map<string, SeriesCompareCacheEntry>();
    for (const [key, entry] of snapshot.compareCache) {
      if (entry.sourceSeriesId !== row.id && entry.targetSeriesId !== row.id) next.set(key, entry);
    }
    for (const [key, controller] of compareControllers) {
      if (key.startsWith(`${row.id}::`) || key.endsWith(`::${row.id}`)) {
        controller.abort();
        compareControllers.delete(key);
      }
    }
    snapshot = { ...snapshot, compareCache: next };
  }

  function removeSeries(seriesId: string): void {
    if (disposed) return;
    if (snapshot.list.status === "loaded") {
      snapshot = {
        ...snapshot,
        list: {
          status: "loaded",
          data: snapshot.list.data.filter((s) => s.id !== seriesId),
        },
      };
    }
    if (snapshot.tree.status === "loaded") {
      const tree = snapshot.tree.data;
      snapshot = {
        ...snapshot,
        tree: {
          status: "loaded",
          data: { ...tree, items: tree.items.filter((s) => s.id !== seriesId) },
        },
      };
    }
    if (snapshot.selectedSeriesId === seriesId) {
      snapshot = { ...snapshot, selectedSeriesId: null, selected: IDLE, compareTargetId: null };
    }
    invalidateComparesForSource(null);
  }

  function markOperationLock(seriesId: string, message: string | null = null): void {
    if (disposed) return;
    snapshot = {
      ...snapshot,
      operationLock: {
        locked: true,
        seriesId,
        observedAt: Date.now(),
        message,
      },
    };
  }

  function clearOperationLock(): void {
    if (disposed) return;
    if (!snapshot.operationLock.locked) return;
    snapshot = {
      ...snapshot,
      operationLock: { locked: false, seriesId: null, observedAt: null, message: null },
    };
  }

  function currentCompare(): SeriesCompareCacheEntry | null {
    const sourceId = snapshot.selectedSeriesId;
    const targetId = snapshot.compareTargetId;
    if (!sourceId || !targetId) return null;
    return snapshot.compareCache.get(compareKey(sourceId, targetId)) ?? null;
  }

  function setParams(next: Partial<ListMigrationSeriesParams>): void {
    if (disposed) return;
    snapshot = { ...snapshot, params: { ...snapshot.params, ...next } };
    triggerLoad(false);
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

  triggerLoad(true);

  return {
    get snapshot() {
      return snapshot;
    },
    refresh,
    setParams,
    selectSeries,
    setCompareTarget,
    replaceSeries,
    removeSeries,
    markOperationLock,
    clearOperationLock,
    currentCompare,
    dispose,
  };
}
