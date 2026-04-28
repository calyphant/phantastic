/**
 * src/lib/api/backups.ts
 *
 * Backup creation, restore (two-phase), schedules, and download.
 *
 * ── Backup status ─────────────────────────────────────────────────────────────
 * Disable "Trigger Backup" button if any backup has status `pending` or `running`.
 *
 * ── Restore protocol (.calyph format) ────────────────────────────────────────
 * Phase 1: restoreBackup(connectionId, backupId, {}) → job_id
 *   Poll: getRestoreJobStatus(jobId) until status === COMPLETED
 *   When completed + has_conflicts: true → show conflict resolution UI
 *
 * Phase 2: restoreBackup(connectionId, backupId, { strategy, restore_session_id }) → job_id
 *   strategy: skip | overwrite | review
 *
 * SQL format: pipe-streams directly to psql. No phases, no conflict detection.
 *
 * ── Schedules (builder+ tier) ─────────────────────────────────────────────────
 * Minimum interval is enforced by billing tier.
 * Returns 403 if tier is too low; 400 if cron interval is below tier minimum.
 */

import { apiCall } from "./transport.js";
import type { ApiResult, RequestOptions } from "./transport.js";
import type {
  Backup,
  BackupsListResponse,
  CreateBackupParams,
  RestoreJobResponse,
  BackupSchedule,
  CreateBackupScheduleParams,
  BackupDownloadResponse,
  DiffChange,
} from "./types.js";

type AuthOpts = Pick<RequestOptions, "token" | "fetchImpl">;

export function listBackups(
  connectionId: string,
  opts: AuthOpts
): Promise<ApiResult<BackupsListResponse>> {
  return apiCall(`/backups/${connectionId}`, opts);
}

/** Async — runs in Celery. Returns 202 immediately with status: "pending". */
export function createBackup(
  connectionId: string,
  params: CreateBackupParams,
  opts: AuthOpts
): Promise<ApiResult<Backup>> {
  return apiCall(`/backups/${connectionId}`, { method: "POST", body: params, ...opts });
}

export function deleteBackup(
  connectionId: string,
  backupId: string,
  opts: AuthOpts
): Promise<ApiResult<undefined>> {
  return apiCall(`/backups/${connectionId}/${backupId}`, { method: "DELETE", ...opts });
}

/**
 * Start or continue a restore. Pass an empty body {} for Phase 1.
 * Pass { strategy, restore_session_id } for Phase 2.
 * Returns a job_id — poll getRestoreJobStatus().
 */
export function restoreBackup(
  connectionId: string,
  backupId: string,
  params: { strategy?: "skip" | "overwrite" | "review"; restore_session_id?: string; per_row_overrides?: null },
  opts: AuthOpts
): Promise<ApiResult<RestoreJobResponse>> {
  return apiCall(`/backups/${connectionId}/${backupId}/restore`, {
    method: "POST",
    body: params,
    ...opts,
  });
}

export function getRestoreJobStatus(
  jobId: string,
  opts: AuthOpts
): Promise<ApiResult<RestoreJobResponse>> {
  return apiCall(`/backups/restore/${jobId}/status`, opts);
}

/** Generate a presigned R2 download URL. */
export function getBackupDownloadUrl(
  connectionId: string,
  backupId: string,
  opts: AuthOpts,
  part = 1
): Promise<ApiResult<BackupDownloadResponse>> {
  return apiCall(`/backups/${connectionId}/${backupId}/download?part=${part}`, opts);
}

/** Diff the embedded DDL schemas of two .calyph backups. */
export function diffBackups(
  connectionId: string,
  backupAId: string,
  backupBId: string,
  opts: AuthOpts
): Promise<ApiResult<DiffChange[]>> {
  return apiCall(`/backups/${connectionId}/diff`, {
    method: "POST",
    body: { backup_a_id: backupAId, backup_b_id: backupBId },
    ...opts,
  });
}

// ─── Schedules ────────────────────────────────────────────────────────────────

export function createBackupSchedule(
  connectionId: string,
  params: CreateBackupScheduleParams,
  opts: AuthOpts
): Promise<ApiResult<BackupSchedule>> {
  return apiCall(`/backups/${connectionId}/schedule`, { method: "POST", body: params, ...opts });
}

export function getBackupSchedule(
  connectionId: string,
  opts: AuthOpts
): Promise<ApiResult<BackupSchedule>> {
  return apiCall(`/backups/${connectionId}/schedule`, opts);
}

export function deleteBackupSchedule(
  connectionId: string,
  opts: AuthOpts
): Promise<ApiResult<undefined>> {
  return apiCall(`/backups/${connectionId}/schedule`, { method: "DELETE", ...opts });
}