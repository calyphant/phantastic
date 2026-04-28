// src/lib/api/backups.ts
/**
 * Calyphant API — Backups
 *
 * Covers:
 *  - GET/POST /api/v1/backups/:conn_id
 *  - GET  /api/v1/backups/:conn_id/:backup_id/download
 *  - POST /api/v1/backups/:conn_id/:backup_id/restore (two-phase)
 *  - POST /api/v1/backups/:conn_id/diff
 *  - DELETE /api/v1/backups/:conn_id/:backup_id
 *  - GET/POST/DELETE /api/v1/backups/:conn_id/schedule
 */

import { get, post, del } from './client.ts';

// ─── Backup ───────────────────────────────────────────────────────────────────

export type BackupFormat = 'calyph' | 'sql';
export type BackupStatus = 'pending' | 'running' | 'completed' | 'failed' | 'restored';

export interface Backup {
	id: string;
	label: string;
	format: BackupFormat;
	status: BackupStatus;
	size_bytes: number | null;
	part_count: number;
	total_rows: number | null;
	schema_version: string | null;
	schema_order_index: number | null;
	error: string | null;
	created_at: string;
	completed_at: string | null;
}

export interface BackupListResponse {
	backups: Backup[];
}

/** List all backups for a connection. */
export function listBackups(connection_id: string): Promise<BackupListResponse> {
	return get<BackupListResponse>(`/api/v1/backups/${connection_id}`);
}

export interface CreateBackupInput {
	label: string;
	format?: BackupFormat;
	schema_only?: boolean;
}

export interface CreatedBackupResponse {
	id: string;
	status: BackupStatus;
	size_bytes: number;
	part_count: number;
	schema_version: string | null;
	schema_order_index: number | null;
}

/**
 * Create a new backup.
 * Large databases are split into multi-part backups (part_count > 1).
 * schema_only: true captures DDL only (no row data).
 */
export function createBackup(
	connection_id: string,
	input: CreateBackupInput
): Promise<CreatedBackupResponse> {
	return post<CreatedBackupResponse>(`/api/v1/backups/${connection_id}`, input);
}

// ─── Download ─────────────────────────────────────────────────────────────────

export interface BackupDownloadResponse {
	url: string;
	expires_in: number;
	part: number;
	total_parts: number;
}

/**
 * Get a pre-signed download URL for a backup file.
 * For multi-part backups, pass the part number (1-based).
 */
export function getBackupDownloadUrl(
	connection_id: string,
	backup_id: string,
	part = 1
): Promise<BackupDownloadResponse> {
	return get<BackupDownloadResponse>(`/api/v1/backups/${connection_id}/${backup_id}/download`, {
		part
	});
}

// ─── Restore (two-phase) ──────────────────────────────────────────────────────

export type RestoreStrategy = 'skip' | 'overwrite' | 'review';

export interface ConflictReport {
	[table: string]: {
		new_rows: number;
		conflicting_count: number;
		conflicting_pks: unknown[];
	};
}

export interface RestorePhase1Response {
	phase: 1;
	restore_session_id: string;
	has_conflicts: boolean;
	conflict_report: ConflictReport;
	message: string;
}

export interface RestorePhase2Input {
	strategy: RestoreStrategy;
	restore_session_id: string;
	/** Only used with strategy: 'review' */
	per_row_overrides?: Record<string, Record<string, 'skip' | 'overwrite'>>;
}

export interface RestorePhase2Response {
	phase: 2;
	strategy: RestoreStrategy;
	restored_tables: string[];
	skipped_rows: Record<string, number>;
	schema_version: string | null;
	schema_order_index: number | null;
	restore_migration_id: string;
	/** true means post-restore audit failed; data was still restored. */
	audit_warning: boolean;
}

/**
 * Restore a backup — two-phase.
 *
 * Phase 1: call with empty body → receive conflict scan and session ID.
 * Phase 2: call with strategy + restore_session_id → executes restore.
 *
 * Session expires after 30 minutes.
 */
export function restoreBackupPhase1(
	connection_id: string,
	backup_id: string
): Promise<RestorePhase1Response> {
	return post<RestorePhase1Response>(`/api/v1/backups/${connection_id}/${backup_id}/restore`, {});
}

export function restoreBackupPhase2(
	connection_id: string,
	backup_id: string,
	input: RestorePhase2Input
): Promise<RestorePhase2Response> {
	return post<RestorePhase2Response>(
		`/api/v1/backups/${connection_id}/${backup_id}/restore`,
		input
	);
}

// ─── Diff two backups ─────────────────────────────────────────────────────────

export interface DiffBackupsInput {
	backup_a_id: string;
	backup_b_id: string;
}

/** Diff the embedded DDL schema of two .calyph backups. */
export function diffBackups(
	connection_id: string,
	input: DiffBackupsInput
): Promise<unknown> {
	// Returns DiffResponse shape — imported from schema-intelligence if needed
	return post<unknown>(`/api/v1/backups/${connection_id}/diff`, input);
}

/** Delete a backup and all its parts from R2 storage (204). */
export function deleteBackup(connection_id: string, backup_id: string): Promise<null> {
	return del<null>(`/api/v1/backups/${connection_id}/${backup_id}`);
}

// ─── Schedules ────────────────────────────────────────────────────────────────

export interface BackupSchedule {
	id: string;
	connection_id: string;
	cron: string;
	label_template: string;
	format: BackupFormat;
	schema_only: boolean;
	enabled: boolean;
	next_run: string;
	last_run: string | null;
	last_backup_id: string | null;
}

export interface CreateScheduleInput {
	cron: string;
	label_template?: string;
	format?: BackupFormat;
	schema_only?: boolean;
}

export interface CreatedScheduleResponse {
	id: string;
	connection_id: string;
	cron: string;
	next_run: string;
	enabled: boolean;
}

/**
 * Create or update the backup schedule for a connection.
 * Only one schedule per connection is allowed.
 */
export function upsertBackupSchedule(
	connection_id: string,
	input: CreateScheduleInput
): Promise<CreatedScheduleResponse> {
	return post<CreatedScheduleResponse>(`/api/v1/backups/${connection_id}/schedule`, input);
}

/** Get the current backup schedule. */
export function getBackupSchedule(connection_id: string): Promise<BackupSchedule> {
	return get<BackupSchedule>(`/api/v1/backups/${connection_id}/schedule`);
}

/** Delete the backup schedule (204). */
export function deleteBackupSchedule(connection_id: string): Promise<null> {
	return del<null>(`/api/v1/backups/${connection_id}/schedule`);
}
