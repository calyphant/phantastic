/**
 * src/lib/api/platform/admin.ts
 *
 * Admin domain API client.
 *
 * BASE URL  : /api/v1
 * PREFIX    : /admin
 * AUTH      : Bearer JWT with `is_superadmin: true` claim.
 *             Every endpoint returns 403 immediately if claim is false.
 *
 * ACCESS GATE:
 *   Decode JWT client-side (no verification needed for display) and check `is_superadmin`.
 *   Hide admin navigation if false. Also enforce a route guard that blocks direct URL access.
 *   Never rely on link-hiding alone.
 *
 * SESSION HANDLING:
 *   On 401 "Token has expired": transparently refresh via POST /auth/refresh and retry once.
 *   If refresh fails: redirect to /login.
 *
 * OPERATIONAL NOTES:
 *   - Tier changes + bans take effect on the user's NEXT API call (not immediately).
 *     Existing valid JWTs continue working until expiry (~60 min).
 *   - Feature flags live in Redis with TTL. Not database-persisted.
 *     If Redis restarts, flags are lost → users revert to tier defaults.
 *   - Superadmin accounts cannot be banned or demoted — 400 from backend.
 *   - Audit log is append-only (immutable). Never deleted.
 *
 * POLLING:
 *   GET /admin/stats — every 60 s on the dashboard.
 *   Do NOT poll faster than 30 s on any admin endpoint.
 */

// ─── Shared types ─────────────────────────────────────────────────────────────

export interface ApiError {
  error: string;
  code:
    | "HTTP_ERROR"
    | "FORBIDDEN"
    | "NOT_FOUND"
    | "CONFLICT"
    | "VALIDATION_ERROR"
    | "RATE_LIMITED"
    | "INTERNAL_ERROR";
  detail: unknown | null;
  request_id: string | null;
}

/** Valid canonical tier values + legacy aliases from billing domain. */
export type Tier =
  | "explorer"
  | "builder"
  | "team"
  | "mega_team"
  | "enterprise"
  | "free"   // legacy alias → "explorer"
  | "pro";   // legacy alias → "builder"

// ─── 5.1  GET /admin/users — List Users ──────────────────────────────────────

export interface ListUsersParams {
  /** Case-insensitive match against email or full_name. Debounce 300 ms. */
  search?: string;
  /** Filter by tier. */
  tier?: Tier;
  /** true = active only; false = banned/inactive only. */
  is_active?: boolean;
  /** Default: 50. Hard cap: 200. */
  limit?: number;
  offset?: number;
}

export interface UserSummary {
  id: string;
  email: string;
  full_name: string;
  tier: Tier;
  is_active: boolean;
  is_verified: boolean;
  /**
   * Superadmin accounts:
   *   - Cannot be banned (400 from backend)
   *   - Cannot be demoted
   *   - Render with lock icon — disable ban + tier-change controls in UI.
   */
  is_superadmin: boolean;
  created_at: string; // ISO-8601 UTC
}

export interface ListUsersResponse {
  users: UserSummary[];
  /** Total matching records — derive page count as Math.ceil(total / limit). */
  total: number;
  limit: number;
  offset: number;
}

// ─── 5.2  GET /admin/users/{id} — User Detail ────────────────────────────────

export interface UserDetail extends UserSummary {
  /**
   * Full preferences object. Treat as opaque display data.
   * May contain any keys (theme, notifications, etc.).
   */
  preferences: Record<string, unknown>;
}

// ─── 5.3  PATCH /admin/users/{id}/tier — Override User Tier ──────────────────

export interface TierOverrideRequest {
  tier: Tier;
}

export interface TierOverrideResponse {
  tier: Tier;
}

/**
 * SIDE EFFECTS:
 *   - Written immediately to user record.
 *   - Audit log entry created: admin.tier_override (includes before + after tier).
 *   - Takes effect on user's NEXT login or token refresh — existing JWTs not invalidated.
 *
 * UI:
 *   - Show confirmation dialog before submitting.
 *   - On 200: refresh user detail view inline.
 *   - Tier downgrade removes features on user's next session — warn in confirmation copy.
 */

// ─── 5.4  PATCH /admin/users/{id}/ban — Ban / Unban User ─────────────────────

export interface BanRequest {
  /** true = ban (deactivate); false = unban (reactivate). */
  ban: boolean;
}

export interface BanResponse {
  banned: boolean;
}

/**
 * SIDE EFFECTS:
 *   - is_active set to false (ban) or true (unban) on user record.
 *   - Audit log entry: admin.user_banned | admin.user_unbanned.
 *   - Active sessions NOT immediately revoked — ban takes effect on next API call.
 *
 * ERROR — 400: "Attempted to ban a superadmin" → toast "Superadmin accounts cannot be banned."
 *
 * UI:
 *   - Disable ban button when is_superadmin:true.
 *   - Button label: "Ban User" (is_active:true) or "Unban User" (is_active:false).
 *   - Ban: destructive confirmation modal with user's email prominently displayed.
 *   - Unban: confirmation modal "This user will be able to log in again immediately."
 *   - On 200: update is_active inline (no page reload).
 */

// ─── 5.5  PATCH /admin/users/{id}/verify — Force-Verify Email ────────────────

export interface VerifyResponse {
  verified: true;
}

/**
 * Marks email as verified without requiring the user to click the verification link.
 * No request body required.
 *
 * NOTE: Does NOT resolve users stuck in the Redis Waiting Room (pre-database state).
 *       This only updates the database record.
 *
 * UI:
 *   - Only show "Force Verify" when is_verified:false.
 *   - Minimal confirmation before calling.
 *   - On 200: update is_verified badge inline.
 */

// ─── 5.6  GET /admin/stats — Platform Stats ──────────────────────────────────

export interface PlatformStats {
  users: {
    total: number;
    new_last_30_days: number;
    /**
     * Count per billing tier.
     * Keys vary — iterate defensively, never hardcode tier names.
     * Only tiers with at least one user appear.
     */
    by_tier: Partial<Record<Tier, number>>;
  };
  connections: number;
  backups: number;
  migrations_applied: number;
}

/**
 * This endpoint runs several COUNT queries — may take 200–500 ms on large platforms.
 * Show skeleton loaders while in flight.
 * Poll every 60 s if dashboard is meant to be live.
 * Do NOT poll faster than 30 s.
 *
 * Growth percentage hint: (new_last_30_days / total) * 100.
 * by_tier → render as horizontal stacked bar or donut chart.
 */

// ─── 5.7  GET /admin/audit — Audit Log ───────────────────────────────────────

export interface AuditLogParams {
  filter_user_id?: string;
  /** Partial case-insensitive match on action name. E.g. "admin", "migration". */
  action?: string;
  /** Default: 100. Hard cap: 500. */
  limit?: number;
  offset?: number;
}

export interface AuditLogEntry {
  id: string;
  /**
   * Actor UUID. null = system/background event → render as "System" with robot icon.
   */
  user_id: string | null;
  /**
   * Dot-separated event name.
   * Known values:
   *   admin.tier_override  → Purple badge (administrative)
   *   admin.user_banned    → Purple badge
   *   admin.user_unbanned  → Purple badge
   *   admin.force_verify   → Purple badge
   *   table_row.insert     → Blue badge (data mutation)
   *   table_row.update     → Blue badge
   *   table_row.delete     → Blue badge
   *   table_row.undo       → Blue badge
   *   Other                → Grey badge (system)
   */
  action: string;
  resource_type: string | null;
  resource_id: string | null;
  /**
   * Before/after snapshot. Shape varies by action.
   * Render as a two-column before/after table.
   * If before is {} or absent → show "—" in the before column.
   * Do NOT attempt to parse structurally — render as formatted JSON diff.
   */
  diff: Record<string, unknown>;
  ip_address: string | null;
  created_at: string; // ISO-8601 UTC
}

export interface AuditLogResponse {
  logs: AuditLogEntry[];
}

/**
 * No `total` count for performance reasons.
 * Use "Load more" pagination (not page numbers).
 * Immutable — every admin action is permanently recorded.
 * Surface this in UI as a trust signal: "All admin actions are permanently logged."
 *
 * Timestamp display: relative time ("3 min ago") with absolute ISO in tooltip.
 */

// ─── 5.8  POST /admin/flags — Set Feature Flag ───────────────────────────────

export type FeatureFlagName =
  | "basic_editor"
  | "schema_viewer"
  | "query_editor"
  | "ai_assist"
  | "ai_assist_lite"
  | "backups"
  | "migrations"
  | "extensions"
  | "team_collab"
  | "monitoring"
  | "advanced_diff"
  | "shared_query_history"
  | "basic_roles_permissions"
  | "workspace_subdomain"
  | "priority_execution"
  | "advanced_monitoring"
  | "role_based_access"
  | "audit_logs"
  | "shared_ai_context"
  | "custom_domain"
  | "advanced_compliance"
  | "dedicated_instance"
  | "sla"
  | "priority_support"
  | "custom_integrations";

export interface SetFlagRequest {
  flag_name: FeatureFlagName;
  user_id: string;
  /** true = override on; false = explicitly disable even if tier would grant it. */
  enabled: boolean;
  /**
   * Days until override expires. After expiry → tier-based default applies.
   * Default: 30.
   */
  ttl_days?: number;
}

export interface SetFlagResponse {
  set: true;
  flag: FeatureFlagName;
  user_id: string;
  enabled: boolean;
}

/**
 * FLAGS LIVE IN REDIS — not database-persisted.
 * Redis restart = flags lost → users revert to tier defaults.
 * Do NOT build UI flows that depend on flags persisting indefinitely.
 *
 * No GET endpoint to list all flags for a user.
 * Maintain optimistic local state after setting — valid until next page reload.
 *
 * `enabled:false` = explicitly disabled (distinct from "remove override").
 * Label in UI: "Explicitly Disable" (not just "Off") to avoid confusion.
 *
 * Display TTL as "Expires in N days" calculated from time of setting.
 *
 * On 500 → Redis is unavailable.
 */

// ─── 5.9  DELETE /admin/flags/{flag_name}/{user_id} — Remove Feature Flag ────

export interface RemoveFlagResponse {
  removed: true;
}

/**
 * Idempotent — returns { removed: true } even if flag did not exist.
 * After removal → user reverts to tier-based default.
 * Use to cancel an override TTL early, or to remove an explicit `enabled:false` lock.
 */

// ─── API client ───────────────────────────────────────────────────────────────

const BASE = "/api/v1";

async function adminFetch<T>(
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

function adminUrl(
  path: string,
  params?: Record<string, string | number | boolean>
): string {
  const url = new URL(
    `${BASE}/admin/${path}`,
    typeof window !== "undefined" ? window.location.origin : "http://localhost"
  );
  if (params) {
    for (const [k, v] of Object.entries(params)) {
      if (v !== undefined && v !== null) url.searchParams.set(k, String(v));
    }
  }
  return url.pathname + url.search;
}

export const adminApi = {
  /**
   * GET /admin/users
   *
   * Debounce `search` param by 300 ms.
   * is_active:false users shown with "Banned" badge — do not hide them.
   * is_superadmin:true → render lock icon, disable ban + tier controls.
   * Page count = Math.ceil(total / limit).
   */
  listUsers(params?: ListUsersParams): Promise<ListUsersResponse> {
    const p: Record<string, string | number | boolean> = {};
    if (params?.search) p.search = params.search;
    if (params?.tier) p.tier = params.tier;
    if (params?.is_active !== undefined) p.is_active = params.is_active;
    if (params?.limit !== undefined) p.limit = params.limit;
    if (params?.offset !== undefined) p.offset = params.offset;
    return adminFetch(adminUrl("users", p));
  },

  /**
   * GET /admin/users/{id}
   *
   * Fetch on user detail page mount.
   * preferences is opaque — render as display data only.
   */
  getUser(userId: string): Promise<UserDetail> {
    return adminFetch(adminUrl(`users/${userId}`));
  },

  /**
   * PATCH /admin/users/{id}/tier
   *
   * Show confirmation dialog before calling.
   * On 200: refresh user detail inline.
   * Tier change takes effect on user's next login/token refresh.
   */
  overrideTier(
    userId: string,
    body: TierOverrideRequest
  ): Promise<TierOverrideResponse> {
    return adminFetch(adminUrl(`users/${userId}/tier`), {
      method: "PATCH",
      body: JSON.stringify(body),
    });
  },

  /**
   * PATCH /admin/users/{id}/ban
   *
   * Require destructive confirmation before ban.
   * On 400: surface "Superadmin accounts cannot be banned."
   * On 200: update is_active inline.
   */
  setBanState(userId: string, body: BanRequest): Promise<BanResponse> {
    return adminFetch(adminUrl(`users/${userId}/ban`), {
      method: "PATCH",
      body: JSON.stringify(body),
    });
  },

  /**
   * PATCH /admin/users/{id}/verify
   *
   * Only call when is_verified:false.
   * On 200: update is_verified badge inline.
   */
  forceVerify(userId: string): Promise<VerifyResponse> {
    return adminFetch(adminUrl(`users/${userId}/verify`), {
      method: "PATCH",
    });
  },

  /**
   * GET /admin/stats
   *
   * Show skeleton loaders while in flight (200–500 ms typical).
   * Poll every 60 s on live dashboard. Never faster than 30 s.
   * by_tier: iterate defensively, never hardcode tier names.
   */
  getStats(): Promise<PlatformStats> {
    return adminFetch(adminUrl("stats"));
  },

  /**
   * GET /admin/audit
   *
   * Load-more pagination (no page numbers) — no `total` count.
   * filter_user_id: pass when viewing audit from user detail page.
   * action: supports partial matching ("admin" surfaces all admin.* events).
   */
  getAuditLog(params?: AuditLogParams): Promise<AuditLogResponse> {
    const p: Record<string, string | number | boolean> = {};
    if (params?.filter_user_id) p.filter_user_id = params.filter_user_id;
    if (params?.action) p.action = params.action;
    if (params?.limit !== undefined) p.limit = params.limit;
    if (params?.offset !== undefined) p.offset = params.offset;
    return adminFetch(adminUrl("audit", p));
  },

  /**
   * POST /admin/flags
   *
   * enabled:false = explicitly disabled (not just "off") — label "Explicitly Disable" in UI.
   * No GET listing — maintain optimistic local state after setting.
   * TTL display = "Expires in N days" from time of setting.
   */
  setFlag(body: SetFlagRequest): Promise<SetFlagResponse> {
    return adminFetch(adminUrl("flags"), {
      method: "POST",
      body: JSON.stringify(body),
    });
  },

  /**
   * DELETE /admin/flags/{flag_name}/{user_id}
   *
   * Idempotent — safe to call even if flag does not exist.
   * Removes explicit override → user reverts to tier default.
   */
  removeFlag(
    flagName: FeatureFlagName,
    userId: string
  ): Promise<RemoveFlagResponse> {
    return adminFetch(adminUrl(`flags/${flagName}/${userId}`), {
      method: "DELETE",
    });
  },
};