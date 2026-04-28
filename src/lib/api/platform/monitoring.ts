/**
 * src/lib/api/platform/monitoring.ts
 *
 * Monitoring domain API client.
 *
 * BASE URL  : /api/v1
 * PREFIX    : /monitoring
 * AUTH      : Bearer JWT — all endpoints
 * SHARE LINK: Blocked at backend — do not gate in frontend
 *
 * KEY CONTRACT:
 *   Every GET endpoint returns HTTP 200 regardless of PostgreSQL privilege level.
 *   Check `restricted: true` on every response BEFORE rendering data.
 *   A restricted panel must render an inline privilege warning, never an empty state.
 *
 * RATE LIMITS:
 *   POST /recommendations — 3 req/min per user. On 429, disable + countdown, no auto-retry.
 *   All other endpoints — shared 100 req/min. On 429, exponential backoff (1s base, max 3 retries).
 *
 * POLLING DEFAULTS:
 *   overview, connections, cache — every 30 s (tab-visible only)
 *   tables                       — every 60 s
 *   locks                        — every 5 s (lock page only)
 *   recommendations              — on-demand only, never background-polled
 *
 * TIMEOUT:
 *   Monitoring endpoints use the workspace pool. Treat requests as errored only after 30 s.
 */

// ─── Shared types ─────────────────────────────────────────────────────────────

/** Standard error envelope returned on all non-2xx responses. */
export interface ApiError {
  error: string;
  code:
    | "UNAUTHENTICATED"
    | "FORBIDDEN"
    | "NOT_FOUND"
    | "VALIDATION_ERROR"
    | "RATE_LIMITED"
    | "AI_PROVIDER_ERROR"
    | "INTERNAL_ERROR";
  detail: Record<string, unknown> | null;
  request_id: string;
}

/**
 * Restricted data envelope.
 * Returned as HTTP 200 when the connected PostgreSQL role lacks the required privilege.
 * Never treat this as an error — render the restriction message instead.
 */
export interface RestrictedEnvelope {
  data: null;
  restricted: true;
  restriction_message: string;
  /** The PostgreSQL role required to unlock this data, or null when extension is missing. */
  required_role: string | null;
}

/** Non-restricted wrapper for list endpoints. */
export interface UnrestrictedEnvelope<T> {
  restricted: false;
  restriction_message: null;
  required_role: null;
  data?: T; // present on some endpoints; others inline the array directly
}

// ─── 6.1  GET /monitoring/{connection_id}/overview ───────────────────────────

/**
 * Full overview — returned when the PostgreSQL role has pg_monitor or superuser.
 * `monitoring_available: true` and `restricted_features` is empty.
 */
export interface OverviewFull {
  total_size: string;
  total_bytes: number;
  active_connections: number;
  max_connections: number;
  tables: number;
  indexes: number;
  cache_hit_ratio: number;
  database_name: string;
  pg_version: string;
  monitoring_available: true;
  restricted_features: [];
  restriction_message?: never;
}

/**
 * Partial overview — returned when pg_monitor is not granted.
 * `monitoring_available: false`; `restricted_features` lists unavailable stats.
 * Render a full-width PrivilegeWarningBanner. Do not hide the page.
 */
export interface OverviewPartial {
  total_size: string;
  total_bytes: number;
  database_name: string;
  pg_version: string;
  tables: number;
  indexes: number;
  monitoring_available: false;
  restricted_features: Array<
    "active_connections" | "cache_hit_ratio" | "pg_stat_activity" | string
  >;
  restriction_message: string;
  active_connections?: never;
  max_connections?: never;
  cache_hit_ratio?: never;
}

export type OverviewResponse = OverviewFull | OverviewPartial;

// ─── 6.2  GET /monitoring/{connection_id}/tables ─────────────────────────────

export interface TableSizeRow {
  table_name: string;
  total_size: string;
  table_size: string;
  index_size: string;
  /** Raw bytes — use for sorting/comparison, not display. */
  total_bytes: number;
  /**
   * PostgreSQL estimate — lags until ANALYZE runs.
   * Never label as "Exact row count." Use "approx." or "estimated."
   */
  row_estimate: number;
  has_indexes: boolean;
  /**
   * Transaction ID age.
   * WARNING: Values > 500_000_000 indicate freeze risk — highlight in UI.
   */
  xid_age: number;
}

export interface TablesResponse {
  tables: TableSizeRow[];
  restricted: false;
}

export type TablesResult = TablesResponse | RestrictedEnvelope;

/** Query params for GET /tables */
export interface TablesParams {
  /** Target PostgreSQL schema. Default: "public" */
  schema_name?: string;
}

// ─── 6.3  GET /monitoring/{connection_id}/indexes ────────────────────────────

export interface IndexStatRow {
  index_name: string;
  table_name: string;
  size: string;
  size_bytes: number;
  /** Total index scans since last pg_stat_reset(). */
  scans: number;
  tuples_read: number;
  tuples_fetched: number;
  is_unique: boolean;
  is_primary: boolean;
  /**
   * true when scans === 0.
   * NOTE: Does not account for newly created indexes or recent pg_stat_reset.
   * Filter for "Show unused only" = is_unused:true && is_primary:false.
   */
  is_unused: boolean;
}

export interface IndexesResponse {
  indexes: IndexStatRow[];
  restricted: false;
}

export type IndexesResult = IndexesResponse | RestrictedEnvelope;

export interface IndexesParams {
  schema_name?: string;
}

// ─── 6.4  GET /monitoring/{connection_id}/queries ────────────────────────────

export interface SlowQueryRow {
  /** Parameterized SQL — literals replaced with $1, $2, etc. by PostgreSQL. */
  query: string;
  calls: number;
  avg_ms: number;
  total_ms: number;
  min_ms: number;
  /**
   * Slowest recorded execution — may dramatically exceed avg_ms due to outliers.
   * Display both avg_ms and max_ms in the UI.
   */
  max_ms: number;
  rows: number;
  shared_blks_hit: number;
  /** High disk reads = cache misses. */
  shared_blks_read: number;
  /**
   * Cache hit percentage.
   * WARNING threshold: < 90% warrants investigation.
   */
  cache_hit_pct: number;
}

export interface QueriesResponse {
  queries: SlowQueryRow[];
  restricted: false;
}

/**
 * Restricted — two distinct sub-cases:
 * 1. Extension not installed: restriction_message contains "not installed", required_role is null.
 *    → Surface "Install pg_stat_statements" shortcut to Extensions manager.
 * 2. Insufficient privileges: required_role is set.
 */
export type QueriesResult =
  | QueriesResponse
  | (RestrictedEnvelope & {
      queries: [];
    });

export interface QueriesParams {
  /**
   * Minimum average execution time to include (ms).
   * Default: 100. Range: 0–5000 (suggest slider 10–5000 ms).
   */
  min_ms?: number;
  /** Default: 20. Range: 1–100. */
  limit?: number;
}

// ─── 6.5  GET /monitoring/{connection_id}/locks ──────────────────────────────

export type LockMode =
  | "AccessShareLock"
  | "RowShareLock"
  | "RowExclusiveLock"
  | "ShareUpdateExclusiveLock"
  | "ShareLock"
  | "ShareRowExclusiveLock"
  | "ExclusiveLock"
  | "AccessExclusiveLock";

export type LockType = "relation" | "transactionid" | "tuple" | string;

export interface LockRow {
  pid: number;
  mode: LockMode;
  /**
   * false = this process is WAITING for the lock.
   * Sort: waiting rows float to top.
   * Long duration + waiting = potential deadlock — surface alert.
   */
  granted: boolean;
  locktype: LockType;
  /** May be null for non-relation locks. */
  table_name: string | null;
  query: string;
  state: "active" | "idle" | "idle in transaction" | string;
  /** Interval format: "HH:MM:SS.mmm" */
  duration: string;
  wait_event_type: string;
  wait_event: string;
}

export interface LocksResponse {
  locks: LockRow[];
  restricted: false;
}

export type LocksResult =
  | LocksResponse
  | (RestrictedEnvelope & { locks: [] });

// ─── 6.6  GET /monitoring/{connection_id}/connections ────────────────────────

/**
 * No restricted/unrestricted wrapper — data returned directly on success.
 * On privilege failure → RestrictedEnvelope (no connections fields).
 *
 * UI thresholds:
 *   utilization = (total / max_connections) * 100
 *   idle_in_transaction > 0  → amber warning (holds locks, prevents vacuuming)
 *   utilization > 80%        → warning
 *   utilization > 95%        → critical (new connections will be refused)
 */
export interface ConnectionStatsData {
  active: number;
  idle: number;
  /**
   * Backends inside an open transaction doing nothing.
   * WARNING: > 0 is amber state — they hold locks and block VACUUM.
   */
  idle_in_transaction: number;
  waiting_on_lock: number;
  total: number;
  max_connections: number;
}

export type ConnectionStatsResult = ConnectionStatsData | RestrictedEnvelope;

// ─── 6.7  GET /monitoring/{connection_id}/cache ──────────────────────────────

/**
 * No restricted/unrestricted wrapper on success.
 * Cache stats are cumulative since last pg_stat_reset().
 * A newly started PostgreSQL server will show artificially low ratios.
 * Values may be null if no tables have been accessed yet.
 *
 * Color thresholds (both table and index):
 *   ≥ 95% → green
 *   85–94% → amber
 *   < 85% → red
 */
export interface CacheStatsData {
  heap_read: number;
  heap_hit: number;
  /** Formula: (heap_hit / (heap_hit + heap_read)) * 100. May be null. */
  table_cache_hit_ratio: number | null;
  idx_read: number;
  idx_hit: number;
  /** Formula: (idx_hit / (idx_hit + idx_read)) * 100. May be null. */
  index_cache_hit_ratio: number | null;
}

export type CacheStatsResult = CacheStatsData | RestrictedEnvelope;

// ─── 6.8  GET /monitoring/{connection_id}/bloat ──────────────────────────────

export interface BloatRow {
  schemaname: string;
  tablename: string;
  real_size: string;
  bloat_size: string;
  /**
   * Heuristic estimate — not a precise measurement.
   * UI thresholds: > 30% → amber, > 50% → red.
   * Note: VACUUM FULL resolves bloat but locks the table — do not suggest casually.
   */
  bloat_ratio_pct: number;
}

export interface BloatResponse {
  bloat: BloatRow[];
  restricted: false;
}

/** Returns at most 20 tables (highest bloat ratio). */
export type BloatResult = BloatResponse | (RestrictedEnvelope & { bloat: [] });

export interface BloatParams {
  schema_name?: string;
}

// ─── 6.9  POST /monitoring/{connection_id}/recommendations ───────────────────

export type ImpactLevel = "high" | "medium" | "low";

export interface IndexRecommendation {
  /** Short action label — ≤ 60 chars. */
  title: string;
  /** Explanation referencing specific query patterns — ≤ 200 chars. */
  reason: string;
  impact: ImpactLevel;
  /** Complete, immediately executable CREATE INDEX statement. */
  sql: string;
  table: string;
  affected_queries: string[];
}

export interface RecommendationsResponse {
  connection_id: string;
  schema: string;
  recommendation_count: number;
  /** Sorted high → medium → low impact in UI. */
  recommendations: IndexRecommendation[];
  note: string;
}

export interface RecommendationsParams {
  schema_name?: string;
  /** Minimum average query time to include in analysis. Default: 100 ms. */
  min_ms?: number;
}

/**
 * Error responses for POST /recommendations:
 *   429 RATE_LIMITED      — disable button + countdown, no auto-retry
 *   500 INTERNAL_ERROR    — AI provider unavailable
 *   503 AI_PROVIDER_ERROR — AI feature globally disabled (AI_AVAILABLE: false)
 */

// ─── 6.10 POST /monitoring/{connection_id}/recommendations/apply ─────────────

export interface ApplyRecommendationRequest {
  /** The CREATE INDEX SQL from the recommendation object. */
  sql: string;
  /** Human-readable label for the migration record. */
  label: string;
  /**
   * Default: false (recommended).
   * ALWAYS prefer false → create migration for review first.
   * Only set true with an explicit user confirmation dialog.
   */
  apply_immediately?: boolean;
}

export interface ApplyRecommendationResponse {
  migration_id: string;
  version: string;
  label: string;
  sql: string;
  syntax_valid: boolean;
  applied: boolean;
  apply_error: string | null;
  message: string;
}

/**
 * Validation failure shape (still HTTP 200):
 *   syntax_valid: false — SQL stored but cannot be applied.
 *   message: "The generated SQL could not be validated..."
 */
export interface ApplyValidationFailure {
  migration_id: string;
  applied: false;
  syntax_valid: false;
  error: string;
  version: string;
}

export type ApplyResult = ApplyRecommendationResponse | ApplyValidationFailure;

/**
 * Error responses for POST /recommendations/apply:
 *   400 VALIDATION_ERROR         — invalid request body
 *   403 INSUFFICIENT_PRIVILEGES  — connection role is read-only
 *   404 NOT_FOUND                — connection not found
 *   500 INTERNAL_ERROR           — migration creation failed
 */

// ─── API client ───────────────────────────────────────────────────────────────

const BASE = "/api/v1";

function monitoringUrl(
  connectionId: string,
  path: string,
  params?: Record<string, string | number | boolean>
): string {
  const url = new URL(
    `${BASE}/monitoring/${connectionId}/${path}`,
    typeof window !== "undefined" ? window.location.origin : "http://localhost"
  );
  if (params) {
    for (const [k, v] of Object.entries(params)) {
      if (v !== undefined && v !== null) url.searchParams.set(k, String(v));
    }
  }
  return url.pathname + url.search;
}

async function monitoringFetch<T>(
  url: string,
  options?: RequestInit
): Promise<T> {
  const res = await fetch(url, {
    headers: {
      "Content-Type": "application/json",
      ...(options?.headers ?? {}),
    },
    ...options,
  });

  if (!res.ok) {
    const err: ApiError = await res.json();
    throw err;
  }

  return res.json() as Promise<T>;
}

// ── Read endpoints ─────────────────────────────────────────────────────────

export const monitoringApi = {
  /**
   * GET /monitoring/{connection_id}/overview
   *
   * Polls every 30 s (tab-visible). Always fetched first on hub page mount.
   * Check `monitoring_available` before deciding which panels to render.
   */
  getOverview(connectionId: string): Promise<OverviewResponse> {
    return monitoringFetch(monitoringUrl(connectionId, "overview"));
  },

  /**
   * GET /monitoring/{connection_id}/tables
   *
   * Default sort in UI: total_bytes descending.
   * Highlight rows where xid_age > 500_000_000.
   * row_estimate values are estimates — label "approx." in UI.
   */
  getTables(
    connectionId: string,
    params?: TablesParams
  ): Promise<TablesResult> {
    return monitoringFetch(monitoringUrl(connectionId, "tables", params));
  },

  /**
   * GET /monitoring/{connection_id}/indexes
   *
   * Default sort: scans ascending (surfaces unused indexes).
   * "Show unused only" filter: is_unused:true && is_primary:false.
   */
  getIndexes(
    connectionId: string,
    params?: IndexesParams
  ): Promise<IndexesResult> {
    return monitoringFetch(monitoringUrl(connectionId, "indexes", params));
  },

  /**
   * GET /monitoring/{connection_id}/queries
   *
   * Provide min_ms slider (10–5000 ms, default 100).
   * Debounce param changes by 500 ms before refetching.
   * Truncate query strings to 200 chars in list; expand on click.
   * When restricted and "not installed": surface Install pg_stat_statements shortcut.
   */
  getQueries(
    connectionId: string,
    params?: QueriesParams
  ): Promise<QueriesResult> {
    return monitoringFetch(monitoringUrl(connectionId, "queries", params));
  },

  /**
   * GET /monitoring/{connection_id}/locks
   *
   * Poll every 5 s on lock page. Pause on tab hidden.
   * Sort: granted:false rows to top.
   * AccessExclusiveLock = most dangerous — highlight red.
   * Empty result = green "No active locks" state (not empty table).
   */
  getLocks(connectionId: string): Promise<LocksResult> {
    return monitoringFetch(monitoringUrl(connectionId, "locks"));
  },

  /**
   * GET /monitoring/{connection_id}/connections
   *
   * Poll every 30 s. Derive utilization_pct = (total / max_connections) * 100.
   * idle_in_transaction > 0 → amber. utilization > 80% → warning. > 95% → critical.
   */
  getConnectionStats(connectionId: string): Promise<ConnectionStatsResult> {
    return monitoringFetch(monitoringUrl(connectionId, "connections"));
  },

  /**
   * GET /monitoring/{connection_id}/cache
   *
   * Cumulative since last pg_stat_reset — values start low on a fresh server.
   * null values = no tables accessed yet.
   * Display as circular gauges with green/amber/red thresholds.
   */
  getCacheStats(connectionId: string): Promise<CacheStatsResult> {
    return monitoringFetch(monitoringUrl(connectionId, "cache"));
  },

  /**
   * GET /monitoring/{connection_id}/bloat
   *
   * Returns top 20 most bloated tables (heuristic — label as estimate).
   * bloat_ratio_pct > 30 → amber, > 50 → red.
   * Do not casually suggest VACUUM FULL (locks table).
   */
  getBloat(connectionId: string, params?: BloatParams): Promise<BloatResult> {
    return monitoringFetch(monitoringUrl(connectionId, "bloat", params));
  },

  // ── Write endpoints ──────────────────────────────────────────────────────

  /**
   * POST /monitoring/{connection_id}/recommendations
   *
   * RATE LIMITED: 3 req/min per user.
   * ON-DEMAND ONLY — never background-poll.
   * Gate behind explicit "Get AI Recommendations" button.
   * Typical latency: 3–8 s.
   *
   * On 429 → disable button, show countdown, no auto-retry.
   * On 503 → "AI features are currently unavailable."
   * recommendation_count === 0 → "No optimizations needed."
   */
  getRecommendations(
    connectionId: string,
    params?: RecommendationsParams
  ): Promise<RecommendationsResponse> {
    return monitoringFetch(
      monitoringUrl(connectionId, "recommendations", params),
      { method: "POST" }
    );
  },

  /**
   * POST /monitoring/{connection_id}/recommendations/apply
   *
   * Default flow: apply_immediately = false (create migration for review).
   * Fast-apply: show confirmation dialog before setting apply_immediately = true.
   *
   * On applied:true → navigate to Migrations page filtered to migration_id.
   * On apply_error → show inline + link to Migrations panel for retry.
   * On syntax_valid:false → "SQL could not be validated. Saved but cannot be applied."
   * On 403 → "Your database role does not have DDL privileges."
   */
  applyRecommendation(
    connectionId: string,
    body: ApplyRecommendationRequest
  ): Promise<ApplyResult> {
    return monitoringFetch(
      monitoringUrl(connectionId, "recommendations/apply"),
      {
        method: "POST",
        body: JSON.stringify(body),
      }
    );
  },
};