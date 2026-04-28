/**
 * src/lib/api/platform/system.ts
 *
 * System Health API client.
 *
 * ROUTES     : /health, /health/ready  (NO /api/v1 prefix — root level)
 *              /metrics                 (infrastructure only — never call from browser)
 * AUTH       : None required — all health endpoints are unauthenticated
 *
 * PURPOSE:
 *   These routes are infrastructure-level probes.
 *   They return no user data — only structural state of the API process,
 *   PostgreSQL pool, and Redis connectivity.
 *
 * USAGE:
 *   /health        → Liveness probe. Called ONCE on app startup.
 *   /health/ready  → Readiness probe. Called on startup + periodic background poll.
 *   /metrics       → Prometheus scrape target. DO NOT call from browser clients.
 *
 * AUTHORITATIVE SIGNAL:
 *   The `status` field in the response body is the authoritative health signal.
 *   Some intermediate proxies swallow 503 → treat `status:"degraded"` as failure
 *   regardless of HTTP status code.
 *
 * NEVER DO:
 *   - Call /health or /health/ready on every navigation event or API call.
 *   - Use health responses to derive authentication state.
 *   - Show raw `checks.database` or `checks.redis` error strings to end users.
 *   - Call /metrics from browser clients.
 *   - Assume /health:200 guarantees database availability (check /health/ready separately).
 *   - Hardcode `version` or `environment` into routing decisions.
 */

// ─── GET /health  (liveness) ─────────────────────────────────────────────────

export type AppEnvironment = "development" | "staging" | "production";

/**
 * Pure liveness response — zero I/O performed by the backend.
 * If this endpoint responds, the API worker is running.
 * Should respond in under 50 ms; slower = worker under extreme CPU pressure.
 */
export interface LivenessResponse {
  /** Always "ok" when this endpoint responds. */
  status: "ok";
  env: AppEnvironment;
}

/**
 * FRONTEND BEHAVIOR on GET /health:
 *   SUCCESS (200)     → proceed to app normally
 *   Network error     → full-screen "Cannot reach Calyphant servers" (non-dismissible)
 *                        with manual "Retry" button
 *   Grace period      → implement 2-retry grace period before showing the blocking screen
 *                        (avoid flash on transient blips)
 *
 * Do NOT poll /health continuously. Use /health/ready for ongoing status.
 */

// ─── GET /health/ready  (readiness) ──────────────────────────────────────────

export type CheckStatus = "ok" | `error: ${string}`;

/**
 * Readiness response.
 * HTTP 200 when status:"ok". HTTP 503 when status:"degraded".
 *
 * Dependency check values:
 *   "ok"          → dependency healthy
 *   "error: ..."  → dependency failing (raw exception detail — do NOT surface to users)
 */
export interface ReadinessResponse {
  status: "ok" | "degraded";
  checks: {
    database: CheckStatus;
    redis: CheckStatus;
  };
  version: string;
  environment: AppEnvironment;
}

/**
 * AFFECTED FEATURES BY DEPENDENCY:
 *
 * database:"error" → COMPLETELY UNAVAILABLE (do not attempt these API calls):
 *   All connection operations, schema editor, query execution, migrations,
 *   backups, auth, team/workspace management, billing, user profile.
 *
 * redis:"error" → DEGRADED (does NOT prevent core database operations):
 *   Rate limiting, AI quota enforcement, WebSocket broadcast,
 *   notification deduplication, schema snapshots, import sessions,
 *   DDL confirmation tokens (drop/delete blocked), password reset,
 *   email verification, row editing presence indicators.
 *
 * redis:"error" does NOT affect: SQL editor, schema browser, migrations.
 * Always communicate SPECIFIC affected features — not a blanket "system down".
 */

/**
 * UI SEVERITY MATRIX:
 *   200 + status:"ok"        → ✅ Healthy — no UI indicator needed
 *   503 + database:"ok"      + redis:"error"   → ⚠️ Warning — show dismissible banner
 *   503 + database:"error"   + redis:"ok"      → 🔴 Critical — blocking screen
 *   503 + database:"error"   + redis:"error"   → 🔴 Critical — blocking screen
 *   Network failure                             → 🔴 Critical — "Cannot connect" screen
 *
 * HEALTH INDICATOR STATES:
 *   Healthy    → Green dot  → "All systems operational"
 *   Degraded   → Amber dot  → "Some features may be limited"
 *   Unavailable→ Red dot    → "Service unavailable"
 * Do NOT expose raw error strings in the indicator tooltip.
 */

/**
 * APP STARTUP SEQUENCE:
 *   Step 1 → GET /health   (liveness — blocks if worker unreachable)
 *   Step 2 → GET /health/ready  (readiness — determines feature availability)
 *   Step 3 → Normal app load (auth token validation, workspace loading)
 *
 * POLLING STRATEGY:
 *   Background poll    → /health/ready every 60 s (tab-visible only)
 *   Degraded recovery  → /health/ready every 30 s
 *   Pre-flight check   → /health/ready on demand (only if last check > 5 min ago)
 *   Manual "Check now" → disable button 5 s after click
 *   Tab hidden         → pause all health polling (Page Visibility API)
 *   Tab visible again  → resume immediately
 *
 * BACKOFF ON REPEATED FAILURE:
 *   1st failure  → no UI change (transient blip tolerance)
 *   2nd failure  → show degraded indicator
 *   3rd failure  → blocking screen if database confirmed down
 *   Recovery     → restore normal UI immediately on next 200 + status:"ok" (no page reload)
 */

/**
 * PRE-FLIGHT ELIGIBLE OPERATIONS (call /health/ready first if last check > 5 min):
 *   - Trigger backup
 *   - Initiate database restore
 *   - Apply migration
 *   - Start import session
 *   - Connect new database
 *
 * Do NOT pre-flight: browsing tables, running queries, viewing schema (unnecessary latency).
 */

// ─── API client ───────────────────────────────────────────────────────────────

async function healthFetch<T>(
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

  // /health/ready returns 503 with a valid JSON body on degraded state.
  // Parse and return regardless of HTTP status — caller inspects `status` field.
  return res.json() as Promise<T>;
}

export const systemApi = {
  /**
   * GET /health
   *
   * Liveness probe — zero I/O.
   * Call ONCE on app startup before any authenticated routes.
   * Network error (no response) → show full-screen blocking state.
   *
   * Expected response time: < 50 ms.
   */
  getLiveness(): Promise<LivenessResponse> {
    return healthFetch("/health");
  },

  /**
   * GET /health/ready
   *
   * Readiness probe — opens live test connections to Postgres and Redis.
   * Expected response time: up to 5 s (3 s timeout per dependency).
   *
   * Parse `response.status` and `response.checks` to determine UI state.
   * HTTP status code alone is not reliable (proxies may swallow 503).
   *
   * Polling frequency:
   *   60 s background (tab visible) → 30 s when degraded → on-demand pre-flight
   */
  getReadiness(): Promise<ReadinessResponse> {
    return healthFetch("/health/ready");
  },
};

// ─── Health state helpers ─────────────────────────────────────────────────────

/** Returns true if the database check is healthy. */
export function isDatabaseHealthy(r: ReadinessResponse): boolean {
  return r.checks.database === "ok";
}

/** Returns true if the Redis check is healthy. */
export function isRedisHealthy(r: ReadinessResponse): boolean {
  return r.checks.redis === "ok";
}

/** Maps a ReadinessResponse to a three-state severity for the health indicator dot. */
export function resolveHealthSeverity(
  r: ReadinessResponse
): "healthy" | "degraded" | "unavailable" {
  if (r.status === "ok") return "healthy";
  if (!isDatabaseHealthy(r)) return "unavailable";
  return "degraded";
}