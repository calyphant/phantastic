/**
 * src/lib/api/admin.ts
 *
 * Superadmin-only endpoints.
 * All routes return 403 for non-superadmins — check `is_superadmin` from the
 * JWT claims before rendering any admin UI.
 */

import { apiCall } from "./transport.js";
import type { ApiResult, RequestOptions } from "./transport.js";
import type {
  AdminUsersResponse,
  AdminUserSummary,
  UserTier,
  PlatformStats,
  AuditLogsResponse,
  FeatureFlagParams,
} from "./types.js";

type AuthOpts = Pick<RequestOptions, "token" | "fetchImpl">;

export function listUsers(
  opts: AuthOpts,
  filters?: {
    search?: string;
    tier?: UserTier;
    is_active?: boolean;
    limit?: number;
    offset?: number;
  }
): Promise<ApiResult<AdminUsersResponse>> {
  const qs = filters
    ? `?${new URLSearchParams(
        Object.entries(filters)
          .filter(([, v]) => v !== undefined)
          .map(([k, v]) => [k, String(v)])
      ).toString()}`
    : "";
  return apiCall(`/admin/users${qs}`, opts);
}

export function getUser(userId: string, opts: AuthOpts): Promise<ApiResult<AdminUserSummary>> {
  return apiCall(`/admin/users/${userId}`, opts);
}

export function setUserTier(
  userId: string,
  tier: UserTier,
  opts: AuthOpts
): Promise<ApiResult<AdminUserSummary>> {
  return apiCall(`/admin/users/${userId}/tier`, { method: "PATCH", body: { tier }, ...opts });
}

export function banUser(
  userId: string,
  ban: boolean,
  opts: AuthOpts
): Promise<ApiResult<AdminUserSummary>> {
  return apiCall(`/admin/users/${userId}/ban`, { method: "PATCH", body: { ban }, ...opts });
}

export function verifyUser(userId: string, opts: AuthOpts): Promise<ApiResult<AdminUserSummary>> {
  return apiCall(`/admin/users/${userId}/verify`, { method: "PATCH", ...opts });
}

export function getPlatformStats(opts: AuthOpts): Promise<ApiResult<PlatformStats>> {
  return apiCall("/admin/stats", opts);
}

export function getAuditLogs(
  opts: AuthOpts,
  filters?: { filter_user_id?: string; action?: string; limit?: number; offset?: number }
): Promise<ApiResult<AuditLogsResponse>> {
  const qs = filters
    ? `?${new URLSearchParams(
        Object.entries(filters)
          .filter(([, v]) => v !== undefined)
          .map(([k, v]) => [k, String(v)])
      ).toString()}`
    : "";
  return apiCall(`/admin/audit${qs}`, opts);
}

export function setFeatureFlag(
  params: FeatureFlagParams,
  opts: AuthOpts
): Promise<ApiResult<unknown>> {
  return apiCall("/admin/flags", { method: "POST", body: params, ...opts });
}

export function removeFeatureFlag(
  flagName: string,
  targetUserId: string,
  opts: AuthOpts
): Promise<ApiResult<undefined>> {
  return apiCall(`/admin/flags/${flagName}/${targetUserId}`, { method: "DELETE", ...opts });
}
