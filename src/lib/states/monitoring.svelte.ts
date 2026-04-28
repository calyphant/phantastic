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
 */

import type {
  MonitoringOverview,
  TableStats,
  IndexStats,
  SlowQuery,
  ConnectionPoolStats,
  IndexRecommendation,
} from "$lib/api/types.js";

export const monitoringState = $state({
  overview: null as MonitoringOverview | null,
  tableStats: [] as TableStats[],
  indexStats: [] as IndexStats[],
  slowQueries: [] as SlowQuery[],
  connectionPool: null as ConnectionPoolStats | null,
  recommendations: [] as IndexRecommendation[],

  // Per-section restricted flags (role lacks privileges for that stat)
  tableStatsRestricted: false,
  indexStatsRestricted: false,
  slowQueriesRestricted: false,

  loadingOverview: false,
  loadingTableStats: false,
  loadingIndexStats: false,
  loadingSlowQueries: false,
  loadingPool: false,
  loadingRecommendations: false,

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
      monitoringState.overview?.monitoring_available === false
    );
  },

  get unusedIndexes(): IndexStats[] {
    return monitoringState.indexStats.filter((i) => i.is_unused);
  },

  get hasHighImpactRecommendations(): boolean {
    return monitoringState.recommendations.some((r) => r.impact === "high");
  },

  // ── Full load ─────────────────────────────────────────────────────────

  /**
   * Load all monitoring data in parallel.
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