/**
 * src/lib/api/migrations.ts
 *
 * Migration management — create, apply, rollback, conflict resolution.
 *
 * ── Lifecycle ─────────────────────────────────────────────────────────────────
 * Migrations are applied in ascending order_index order.
 * Prefer order_index over version strings in history diffs — integers are stable.
 *
 * ── After create() — check these fields ──────────────────────────────────────
 *   syntax_valid: false  → stored but CANNOT be applied. Delete and fix the SQL.
 *   has_conflict: true   → stored but apply is blocked until resolved.
 *
 * ── Apply constraints ─────────────────────────────────────────────────────────
 *   Lock acquisition timeout: 2s (returns 55P03 if table is locked)
 *   Statement execution timeout: 30s
 *   Use force_apply: true only after reviewing conflicts.
 *
 * ── WS events ─────────────────────────────────────────────────────────────────
 *   `migration_applied` → refresh migration list
 *   `migration_failed`  → show error badge + notification
 *   Listen for these instead of polling after apply/rollback calls.
 */

import { apiCall } from "./transport.js";
import type { ApiResult, RequestOptions } from "./transport.js";
import type {
  Migration,
  MigrationConflictsResponse,
  CreateMigrationParams,
  ResolveMigrationParams,
  MigrationExportResponse,
} from "./types.js";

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

export function getMigrationConflicts(
  connectionId: string,
  opts: AuthOpts
): Promise<ApiResult<MigrationConflictsResponse>> {
  return apiCall(`/migrations/${connectionId}/conflicts`, opts);
}

/** Returns 201. Check syntax_valid and has_conflict on the response. */
export function createMigration(
  connectionId: string,
  params: CreateMigrationParams,
  opts: AuthOpts
): Promise<ApiResult<Migration>> {
  return apiCall(`/migrations/${connectionId}`, { method: "POST", body: params, ...opts });
}

/**
 * Apply a migration. WS events `migration_applied` or `migration_failed` fire on completion.
 * Use force_apply: true only after reviewing conflicts.
 */
export function applyMigration(
  connectionId: string,
  migrationId: string,
  opts: AuthOpts,
  forceApply = false
): Promise<ApiResult<Migration>> {
  return apiCall(`/migrations/${connectionId}/${migrationId}/apply`, {
    method: "POST",
    body: { force_apply: forceApply },
    ...opts,
  });
}

/** Apply all pending migrations. Stops on conflict unless force_apply. */
export function applyAllMigrations(
  connectionId: string,
  opts: AuthOpts,
  forceApply = false
): Promise<ApiResult<Migration[]>> {
  return apiCall(`/migrations/${connectionId}/apply-all`, {
    method: "POST",
    body: { force_apply: forceApply },
    ...opts,
  });
}

/** Rollback requires down_sql to be set on the migration. */
export function rollbackMigration(
  connectionId: string,
  migrationId: string,
  opts: AuthOpts
): Promise<ApiResult<Migration>> {
  return apiCall(`/migrations/${connectionId}/${migrationId}/rollback`, {
    method: "POST",
    ...opts,
  });
}

/**
 * Resolve a conflict.
 * strategies:
 *   accept  → clear conflict flag, apply proceeds normally
 *   rebase  → move after target_migration_id
 *   skip    → mark applied without executing SQL
 *   squash  → merge SQL into target, delete this record
 */
export function resolveMigration(
  connectionId: string,
  migrationId: string,
  params: ResolveMigrationParams,
  opts: AuthOpts
): Promise<ApiResult<Migration>> {
  return apiCall(`/migrations/${connectionId}/${migrationId}/resolve`, {
    method: "POST",
    body: params,
    ...opts,
  });
}

/** Can only delete unapplied migrations. Must rollback first if applied. */
export function deleteMigration(
  connectionId: string,
  migrationId: string,
  opts: AuthOpts
): Promise<ApiResult<undefined>> {
  return apiCall(`/migrations/${connectionId}/${migrationId}`, { method: "DELETE", ...opts });
}

/** Export as Alembic-compatible .py file. */
export function exportMigration(
  connectionId: string,
  migrationId: string,
  opts: AuthOpts
): Promise<ApiResult<MigrationExportResponse>> {
  return apiCall(`/migrations/${connectionId}/${migrationId}/export`, opts);
}