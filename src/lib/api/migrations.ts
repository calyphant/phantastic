/**
 * src/lib/api/migrations.ts
 *
 * Migration management.
 *
 * generated_by values: manual | diff | ai | auto | restore
 *
 * Ordering: migrations are applied in ascending order_index order.
 * Prefer order_index over version strings when doing history diffs — they
 * are stable integers, whereas version strings are timestamps that can
 * theoretically collide in distributed scenarios.
 *
 * On apply/rollback:
 *   The server fires a `migration_applied` or `migration_failed` WS event
 *   after the operation. Listen for these to refresh the migration list
 *   rather than polling.
 */

import { apiCall } from "./transport.js";
import type { ApiResult, RequestOptions } from "./transport.js";
import type { Migration, CreateMigrationParams } from "./types.js";

type AuthOpts = Pick<RequestOptions, "token" | "fetchImpl">;

export function listMigrations(
  connectionId: string,
  opts: AuthOpts,
  filters?: { applied?: boolean; limit?: number; offset?: number }
): Promise<ApiResult<Migration[]>> {
  const qs = filters
    ? `?${new URLSearchParams(
        Object.entries(filters)
          .filter(([, v]) => v !== undefined)
          .map(([k, v]) => [k, String(v)])
      ).toString()}`
    : "";
  return apiCall(`/migrations/${connectionId}${qs}`, opts);
}

export function getMigration(
  connectionId: string,
  migrationId: string,
  opts: AuthOpts
): Promise<ApiResult<Migration>> {
  return apiCall(`/migrations/${connectionId}/${migrationId}`, opts);
}

export function createMigration(
  connectionId: string,
  params: CreateMigrationParams,
  opts: AuthOpts
): Promise<ApiResult<Migration>> {
  return apiCall(`/migrations/${connectionId}`, { method: "POST", body: params, ...opts });
}

/** Apply a migration. WS event `migration_applied` or `migration_failed` fires on completion. */
export function applyMigration(
  connectionId: string,
  migrationId: string,
  opts: AuthOpts,
  dryRun = false
): Promise<ApiResult<Migration>> {
  return apiCall(`/migrations/${connectionId}/${migrationId}/apply`, {
    method: "POST",
    body: { dry_run: dryRun },
    ...opts,
  });
}

/** Rollback a migration using its down_sql. */
export function rollbackMigration(
  connectionId: string,
  migrationId: string,
  opts: AuthOpts,
  dryRun = false
): Promise<ApiResult<Migration>> {
  return apiCall(`/migrations/${connectionId}/${migrationId}/rollback`, {
    method: "POST",
    body: { dry_run: dryRun },
    ...opts,
  });
}

export function deleteMigration(
  connectionId: string,
  migrationId: string,
  opts: AuthOpts
): Promise<ApiResult<undefined>> {
  return apiCall(`/migrations/${connectionId}/${migrationId}`, {
    method: "DELETE",
    ...opts,
  });
}
