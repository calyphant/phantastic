import type { MigrationSeriesResponse, MigrationSeriesStatus } from "#lib/api/types.ts";

/**
 * View-layer state for the multi-lane series timeline. Owns only per-viewer
 * ephemera the tree endpoint doesn't carry:
 *
 * - `visibleSeriesIds` — which lanes the center renders. Null until the
 *   page seeds defaults from the loaded tree (active lane expanded, others
 *   toggled from the left rail).
 * - Filter chips + text search (status set, lowercased free text).
 * - `selectedMigrationId` — the focused card in the center.
 *
 * Selection of the *series* (detail / compare source) stays in
 * `series-state.svelte.ts` — this store never duplicates it. Persisted per
 * connection in sessionStorage so rail toggles survive route re-mounts.
 */

export interface LanesViewFilters {
  /** Empty set = show everything; a chip flips on inclusion. */
  statuses: ReadonlySet<MigrationSeriesStatus>;
  /** Lowercased at set time; matched against `series.name.toLowerCase()`. */
  search: string;
}

export interface LanesViewSnapshot {
  visibleSeriesIds: ReadonlySet<string> | null;
  filters: LanesViewFilters;
  selectedMigrationId: string | null;
}

export interface LanesViewStorage {
  read(): unknown;
  write(payload: unknown): void;
}

export interface LanesViewStateOptions {
  connectionId: string;
  storage?: LanesViewStorage;
  persistDebounceMs?: number;
}

export interface SeriesLanesViewState {
  readonly snapshot: LanesViewSnapshot;
  /** Seed defaults once per tree load: active (else root) expanded. No-op after first seed. */
  ensureVisibleDefaults(options: {
    activeSeriesId: string | null;
    rootSeriesId: string | null;
  }): void;
  /** Drop visible ids that no longer exist in the tree (post-archive/merge). */
  pruneUnknown(knownIds: ReadonlySet<string>): void;
  /** Clear the selected migration when it is no longer rendered. */
  pruneSelectedMigration(knownMigrationIds: ReadonlySet<string>): void;
  toggleSeriesVisibility(seriesId: string): void;
  showOnly(seriesId: string): void;
  /**
   * Isolate toggle: first press narrows to the lane and remembers the
   * previous set; pressing again while isolated restores it. Any manual
   * visibility change (toggle, show-all, ensure) clears the memory.
   */
  toggleIsolate(seriesId: string): void;
  /** Series id currently isolated via `toggleIsolate`, or null. */
  isolatedTo(): string | null;
  showAll(seriesIds: readonly string[]): void;
  ensureVisible(seriesId: string): void;
  selectMigration(migrationId: string | null): void;
  toggleStatus(status: MigrationSeriesStatus): void;
  setSearch(text: string): void;
  clearFilters(): void;
  matchesFilter(series: MigrationSeriesResponse): boolean;
  dispose(): void;
}

function defaultFilters(): LanesViewFilters {
  // Plain Set: the snapshot is replaced wholesale on mutation, so
  // SvelteSet per-key tracking would add overhead for no benefit.
  return { statuses: new Set(), search: "" };
}

export function lanesViewStorageKey(connectionId: string): string {
  return `series-lanes-view/${connectionId}`;
}

export function browserLanesViewStorage(connectionId: string): LanesViewStorage {
  const key = lanesViewStorageKey(connectionId);
  return {
    read() {
      if (typeof window === "undefined") return null;
      try {
        const raw = window.sessionStorage.getItem(key);
        return raw ? JSON.parse(raw) : null;
      } catch {
        return null;
      }
    },
    write(payload) {
      if (typeof window === "undefined") return;
      try {
        window.sessionStorage.setItem(key, JSON.stringify(payload));
      } catch {
        // Quota / access errors fall back to in-memory state.
      }
    },
  };
}

interface PersistedShape {
  v: 1;
  visible: string[] | null;
  statuses: MigrationSeriesStatus[];
  search: string;
}

const VALID_STATUSES: ReadonlySet<MigrationSeriesStatus> = new Set([
  "active",
  "archived",
  "merged",
  "abandoned",
]);

export function serializeLanesView(snapshot: LanesViewSnapshot): PersistedShape {
  return {
    v: 1,
    visible: snapshot.visibleSeriesIds ? [...snapshot.visibleSeriesIds] : null,
    statuses: [...snapshot.filters.statuses],
    search: snapshot.filters.search,
  };
}

export function deserializeLanesView(
  raw: unknown
): Partial<Pick<LanesViewSnapshot, "visibleSeriesIds" | "filters">> | null {
  if (!raw || typeof raw !== "object") return null;
  const record = raw as Record<string, unknown>;
  if (record.v !== 1) return null;
  const out: Partial<Pick<LanesViewSnapshot, "visibleSeriesIds" | "filters">> = {};
  if (Array.isArray(record.visible)) {
    const ids = record.visible.filter((id): id is string => typeof id === "string");
    // eslint-disable-next-line svelte/prefer-svelte-reactivity
    out.visibleSeriesIds = new Set(ids);
  } else if (record.visible === null) {
    out.visibleSeriesIds = null;
  }
  if (record.statuses !== undefined || record.search !== undefined) {
    const statusesRaw = Array.isArray(record.statuses) ? record.statuses : [];
    // eslint-disable-next-line svelte/prefer-svelte-reactivity
    const statuses = new Set<MigrationSeriesStatus>();
    for (const status of statusesRaw) {
      if (typeof status === "string" && VALID_STATUSES.has(status as MigrationSeriesStatus)) {
        statuses.add(status as MigrationSeriesStatus);
      }
    }
    out.filters = {
      statuses,
      search: typeof record.search === "string" ? record.search.toLowerCase() : "",
    };
  }
  return out;
}

export function seriesMatchesLanesFilter(
  series: MigrationSeriesResponse,
  filters: LanesViewFilters
): boolean {
  if (filters.statuses.size > 0 && !filters.statuses.has(series.status)) return false;
  if (filters.search && !series.name.toLowerCase().includes(filters.search)) return false;
  return true;
}

export function createSeriesLanesViewState(options: LanesViewStateOptions): SeriesLanesViewState {
  const storage = options.storage ?? browserLanesViewStorage(options.connectionId);
  const persistDebounceMs = options.persistDebounceMs ?? 250;

  const restored = deserializeLanesView(storage.read());

  let snapshot = $state<LanesViewSnapshot>({
    visibleSeriesIds: restored?.visibleSeriesIds ?? null,
    filters: restored?.filters ?? defaultFilters(),
    selectedMigrationId: null,
  });

  let disposed = false;
  let persistTimer: ReturnType<typeof setTimeout> | null = null;

  function schedulePersist(): void {
    if (disposed) return;
    if (persistDebounceMs === 0) {
      storage.write(serializeLanesView(snapshot));
      return;
    }
    if (persistTimer) clearTimeout(persistTimer);
    persistTimer = setTimeout(() => {
      persistTimer = null;
      if (!disposed) storage.write(serializeLanesView(snapshot));
    }, persistDebounceMs);
  }

  function setVisible(next: ReadonlySet<string>): void {
    snapshot = { ...snapshot, visibleSeriesIds: next };
    schedulePersist();
  }

  function ensureVisibleDefaults(active: {
    activeSeriesId: string | null;
    rootSeriesId: string | null;
  }): void {
    if (disposed || snapshot.visibleSeriesIds !== null) return;
    const seed = active.activeSeriesId ?? active.rootSeriesId;
    // eslint-disable-next-line svelte/prefer-svelte-reactivity
    setVisible(new Set(seed ? [seed] : []));
  }

  // Restore memory for the isolate toggle. Ephemeral by design: it
  // describes the interaction that just happened, not a preference worth
  // keeping across mounts — so it lives outside the persisted snapshot.
  let isolatedFrom: Set<string> | null = null;

  function clearIsolateMemory(): void {
    isolatedFrom = null;
  }

  function pruneUnknown(knownIds: ReadonlySet<string>): void {
    if (disposed || snapshot.visibleSeriesIds === null) return;
    let changed = false;
    // eslint-disable-next-line svelte/prefer-svelte-reactivity
    const next = new Set<string>();
    for (const id of snapshot.visibleSeriesIds) {
      if (knownIds.has(id)) next.add(id);
      else changed = true;
    }
    if (changed) setVisible(next);
    if (isolatedFrom) {
      // eslint-disable-next-line svelte/prefer-svelte-reactivity
      const memory = new Set<string>();
      for (const id of isolatedFrom) if (knownIds.has(id)) memory.add(id);
      isolatedFrom = memory.size > 0 ? memory : null;
    }
  }

  function pruneSelectedMigration(knownMigrationIds: ReadonlySet<string>): void {
    if (disposed || snapshot.selectedMigrationId === null) return;
    if (!knownMigrationIds.has(snapshot.selectedMigrationId)) {
      snapshot = { ...snapshot, selectedMigrationId: null };
    }
  }

  function toggleSeriesVisibility(seriesId: string): void {
    if (disposed) return;
    clearIsolateMemory();
    // eslint-disable-next-line svelte/prefer-svelte-reactivity
    const next = new Set(snapshot.visibleSeriesIds ?? []);
    if (next.has(seriesId)) next.delete(seriesId);
    else next.add(seriesId);
    setVisible(next);
  }

  function showOnly(seriesId: string): void {
    if (disposed) return;
    clearIsolateMemory();
    // eslint-disable-next-line svelte/prefer-svelte-reactivity
    setVisible(new Set([seriesId]));
  }

  function toggleIsolate(seriesId: string): void {
    if (disposed) return;
    const current = snapshot.visibleSeriesIds;
    if (isolatedFrom && current && current.size === 1 && current.has(seriesId)) {
      setVisible(isolatedFrom);
      clearIsolateMemory();
      return;
    }
    // eslint-disable-next-line svelte/prefer-svelte-reactivity
    isolatedFrom = new Set(current ?? []);
    // eslint-disable-next-line svelte/prefer-svelte-reactivity
    setVisible(new Set([seriesId]));
  }

  function isolatedTo(): string | null {
    const current = snapshot.visibleSeriesIds;
    if (!isolatedFrom || !current || current.size !== 1) return null;
    const [only] = current;
    return only;
  }

  function showAll(seriesIds: readonly string[]): void {
    if (disposed) return;
    clearIsolateMemory();
    // eslint-disable-next-line svelte/prefer-svelte-reactivity
    setVisible(new Set(seriesIds));
  }

  function ensureVisible(seriesId: string): void {
    if (disposed) return;
    if (snapshot.visibleSeriesIds?.has(seriesId)) return;
    clearIsolateMemory();
    // eslint-disable-next-line svelte/prefer-svelte-reactivity
    const next = new Set(snapshot.visibleSeriesIds ?? []);
    next.add(seriesId);
    setVisible(next);
  }

  function selectMigration(migrationId: string | null): void {
    if (disposed) return;
    if (snapshot.selectedMigrationId === migrationId) return;
    snapshot = { ...snapshot, selectedMigrationId: migrationId };
  }

  function toggleStatus(status: MigrationSeriesStatus): void {
    if (disposed) return;
    // eslint-disable-next-line svelte/prefer-svelte-reactivity
    const next = new Set(snapshot.filters.statuses);
    if (next.has(status)) next.delete(status);
    else next.add(status);
    snapshot = { ...snapshot, filters: { ...snapshot.filters, statuses: next } };
    schedulePersist();
  }

  function setSearch(text: string): void {
    if (disposed) return;
    const search = text.toLowerCase();
    if (snapshot.filters.search === search) return;
    snapshot = { ...snapshot, filters: { ...snapshot.filters, search } };
    schedulePersist();
  }

  function clearFilters(): void {
    if (disposed) return;
    snapshot = { ...snapshot, filters: defaultFilters() };
    schedulePersist();
  }

  function matchesFilter(series: MigrationSeriesResponse): boolean {
    return seriesMatchesLanesFilter(series, snapshot.filters);
  }

  function dispose(): void {
    if (disposed) return;
    disposed = true;
    if (persistTimer) {
      clearTimeout(persistTimer);
      persistTimer = null;
      storage.write(serializeLanesView(snapshot));
    }
  }

  return {
    get snapshot() {
      return snapshot;
    },
    ensureVisibleDefaults,
    pruneUnknown,
    pruneSelectedMigration,
    toggleSeriesVisibility,
    showOnly,
    toggleIsolate,
    isolatedTo,
    showAll,
    ensureVisible,
    selectMigration,
    toggleStatus,
    setSearch,
    clearFilters,
    matchesFilter,
    dispose,
  };
}
