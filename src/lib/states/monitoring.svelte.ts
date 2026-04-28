/**
 * src/lib/states/monitoring.svelte.ts
 *
 * Database health monitoring state.
 *
 * ── Privilege degradation ─────────────────────────────────────────────────────
 * The monitoring API fails gracefully when the DB role lacks privileges.
 * Instead of 403, it returns { restricted: true, message: "..." }.
 * Always check monitoringState.restricted before rendering stats — show a
 * "Restricted: missing pg_stat_user_tables privilege" badge rather than
 * hiding the panel entirely.
 *
 * ── Loading strategy ──────────────────────────────────────────────────────────
 * Call monitoringState.load(connectionId, token) on page mount.
 * All sections load in parallel. Individual section loaders are exposed so
 * components can refresh specific panels (e.g. after applying a recommendation).
 *
 * ── Recommendations flow ──────────────────────────────────────────────────────
 * Rate limited: 3/min. The UI should debounce the "Analyze" button.
 * After applyRecommendation(), call loadIndexStats() to reflect the new index.
 *
 * ── Slow query threshold ─────────────────────────────────────────────────────
 * Default min_ms is 100. Components can override via loadSlowQueries(id, token, 50).
 *
 * ── Bloat warning ─────────────────────────────────────────────────────────────
 * loadBloat() runs an expensive query — call at most once per page mount,
 * never in a polling loop. Do not include it in load() by default.
 * Add it to load() only if the page explicitly requires it.
 */

import type {
  MonitoringOverview,
  TableStats,
  IndexStats,
  SlowQuery,
  ConnectionPoolStats,
  IndexRecommendation,
  CacheStats,
  LockInfo,
  BloatEntry,
} from "$lib/api/types.js";

export const monitoringState = $state({
  overview: null as MonitoringOverview | null,
  tableStats: [] as TableStats[],
  indexStats: [] as IndexStats[],
  slowQueries: [] as SlowQuery[],
  connectionPool: null as ConnectionPoolStats | null,
  recommendations: [] as IndexRecommendation[],

  // FIX: cacheStats, locks, and bloat were missing — added with their restricted flags
  cacheStats: null as CacheStats | null,
  /** Active PostgreSQL lock conflicts. Call loadLocks() to populate. */
  locks: [] as LockInfo[],
  locksRestricted: false,
  /** Table and index bloat. Call loadBloat() — expensive, once per mount only. */
  bloatTables: [] as BloatEntry[],
  bloatIndexes: [] as BloatEntry[],
  bloatRestricted: false,

  // Per-section restricted flags (role lacks privileges for that stat)
  tableStatsRestricted: false,
  indexStatsRestricted: false,
  slowQueriesRestricted: false,
  cacheStatsRestricted: false,

  loadingOverview: false,
  loadingTableStats: false,
  loadingIndexStats: false,
  loadingSlowQueries: false,
  loadingPool: false,
  loadingRecommendations: false,
  loadingCacheStats: false,
  loadingLocks: false,
  loadingBloat: false,

  applyingRecommendation: false,

  error: null as string | null,

  _connectionId: null as string | null,
  _token: null as string | null,

  // ── Derived ────────────────────────────────────────────────────────────

  /**
   * True when ANY section lacks monitoring privileges.
   * Drive the global "Restricted" banner from this.
   */
  get restricted(): boolean {
    return (
      monitoringState.tableStatsRestricted ||
      monitoringState.indexStatsRestricted ||
      monitoringState.slowQueriesRestricted ||
      monitoringState.cacheStatsRestricted ||
      monitoringState.locksRestricted ||
      monitoringState.overview?.monitoring_available === false
    );
  },

  get unusedIndexes(): IndexStats[] {
    return monitoringState.indexStats.filter((i) => i.is_unused);
  },

  get hasHighImpactRecommendations(): boolean {
    return monitoringState.recommendations.some((r) => r.impact === "high");
  },

  /** Active lock count — drive the "Locks" badge from this. */
  get activeLockCount(): number {
    return monitoringState.locks.filter((l) => !l.granted).length;
  },

  // ── Full load ─────────────────────────────────────────────────────────

  /**
   * Load core monitoring data in parallel.
   * Excludes bloat (expensive) — call loadBloat() separately only when needed.
   * Individual sections degrade gracefully on privilege restrictions.
   */
  async load(connectionId: string, token: string): Promise<void> {
    monitoringState._connectionId = connectionId;
    monitoringState._token = token;
    monitoringState.error = null;

    await Promise.all([
      monitoringState.loadOverview(connectionId, token),
      monitoringState.loadTableStats(connectionId, token),
      monitoringState.loadIndexStats(connectionId, token),
      monitoringState.loadSlowQueries(connectionId, token),
      monitoringState.loadConnectionPool(connectionId, token),
      monitoringState.loadCacheStats(connectionId, token),
      monitoringState.loadLocks(connectionId, token),
    ]);
  },

  // ── Individual section loaders ────────────────────────────────────────

  async loadOverview(connectionId: string, token: string): Promise<void> {
    monitoringState.loadingOverview = true;
    try {
      const { monitoring } = await import("$lib/api/index.js");
      const result = await monitoring.getOverview(connectionId, { token });
      if (result.ok) {
        monitoringState.overview = result.data;
      } else {
        monitoringState.error = result.error.error;
      }
    } finally {
      monitoringState.loadingOverview = false;
    }
  },

  async loadTableStats(
    connectionId: string,
    token: string,
    schemaName = "public"
  ): Promise<void> {
    monitoringState.loadingTableStats = true;
    try {
      const { monitoring } = await import("$lib/api/index.js");
      const result = await monitoring.getTableStats(connectionId, { token }, schemaName);
      if (result.ok) {
        monitoringState.tableStats = result.data.tables;
        monitoringState.tableStatsRestricted = result.data.restricted;
      }
    } finally {
      monitoringState.loadingTableStats = false;
    }
  },

  async loadIndexStats(
    connectionId: string,
    token: string,
    schemaName = "public"
  ): Promise<void> {
    monitoringState.loadingIndexStats = true;
    try {
      const { monitoring } = await import("$lib/api/index.js");
      const result = await monitoring.getIndexStats(connectionId, { token }, schemaName);
      if (result.ok) {
        monitoringState.indexStats = result.data.indexes;
        monitoringState.indexStatsRestricted = result.data.restricted;
      }
    } finally {
      monitoringState.loadingIndexStats = false;
    }
  },

  async loadSlowQueries(
    connectionId: string,
    token: string,
    minMs = 100
  ): Promise<void> {
    monitoringState.loadingSlowQueries = true;
    try {
      const { monitoring } = await import("$lib/api/index.js");
      const result = await monitoring.getSlowQueries(connectionId, { token }, { min_ms: minMs });
      if (result.ok) {
        monitoringState.slowQueries = result.data.queries;
        monitoringState.slowQueriesRestricted = result.data.restricted;
      }
    } finally {
      monitoringState.loadingSlowQueries = false;
    }
  },

  async loadConnectionPool(connectionId: string, token: string): Promise<void> {
    monitoringState.loadingPool = true;
    try {
      const { monitoring } = await import("$lib/api/index.js");
      const result = await monitoring.getConnectionPoolStats(connectionId, { token });
      if (result.ok) monitoringState.connectionPool = result.data;
    } finally {
      monitoringState.loadingPool = false;
    }
  },

  // FIX: loadCacheStats was not implemented despite getCacheStats() existing in monitoring.ts
  async loadCacheStats(connectionId: string, token: string): Promise<void> {
    monitoringState.loadingCacheStats = true;
    try {
      const { monitoring } = await import("$lib/api/index.js");
      const result = await monitoring.getCacheStats(connectionId, { token });
      if (result.ok) {
        monitoringState.cacheStats = result.data;
        monitoringState.cacheStatsRestricted = result.data.restricted;
      }
    } finally {
      monitoringState.loadingCacheStats = false;
    }
  },

  // FIX: loadLocks was not implemented despite getLocks() existing in monitoring.ts
  async loadLocks(connectionId: string, token: string): Promise<void> {
    monitoringState.loadingLocks = true;
    try {
      const { monitoring } = await import("$lib/api/index.js");
      const result = await monitoring.getLocks(connectionId, { token });
      if (result.ok) {
        monitoringState.locks = result.data.locks;
        monitoringState.locksRestricted = result.data.restricted;
      }
    } finally {
      monitoringState.loadingLocks = false;
    }
  },

  /**
   * Load table and index bloat estimates.
   * EXPENSIVE — runs a full pg_stat_user_tables scan. Call at most once per
   * page mount. Never include in a polling loop or in load().
   */
  async loadBloat(connectionId: string, token: string): Promise<void> {
    monitoringState.loadingBloat = true;
    try {
      const { monitoring } = await import("$lib/api/index.js");
      const result = await monitoring.getBloat(connectionId, { token });
      if (result.ok) {
        monitoringState.bloatTables = result.data.tables;
        monitoringState.bloatIndexes = result.data.indexes;
        monitoringState.bloatRestricted = result.data.restricted;
      }
    } finally {
      monitoringState.loadingBloat = false;
    }
  },

  /**
   * Rate limited: 3/min. Debounce the UI button before calling this.
   * Automatically refreshes indexStats after recommendations are loaded.
   */
  async loadRecommendations(
    connectionId: string,
    token: string,
    options: { schemaName?: string; minMs?: number } = {}
  ): Promise<void> {
    monitoringState.loadingRecommendations = true;
    try {
      const { monitoring } = await import("$lib/api/index.js");
      const result = await monitoring.getIndexRecommendations(
        connectionId,
        { token },
        options
      );
      if (result.ok) {
        monitoringState.recommendations = result.data.recommendations;
      }
    } finally {
      monitoringState.loadingRecommendations = false;
    }
  },

  /**
   * Apply an index recommendation.
   * On success, refreshes indexStats to reflect the new index.
   * Returns true on success, false on error.
   */
  async applyRecommendation(
    connectionId: string,
    token: string,
    sql: string,
    label: string,
    applyImmediately = false
  ): Promise<boolean> {
    monitoringState.applyingRecommendation = true;
    try {
      const { monitoring } = await import("$lib/api/index.js");
      const result = await monitoring.applyRecommendation(
        connectionId,
        { sql, label, apply_immediately: applyImmediately },
        { token }
      );
      if (result.ok) {
        // Refresh indexes to reflect the applied recommendation
        await monitoringState.loadIndexStats(connectionId, token);
        return true;
      }
      return false;
    } finally {
      monitoringState.applyingRecommendation = false;
    }
  },

  // ── Invalidation ──────────────────────────────────────────────────────

  /** Re-run the full load with stored credentials. */
  invalidate(): void {
    if (monitoringState._connectionId && monitoringState._token) {
      void monitoringState.load(monitoringState._connectionId, monitoringState._token);
    }
  },
});